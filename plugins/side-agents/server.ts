// Server facet for pasky.side-agents:
// - Chord SQLite tables for tracked side-agent sessions (`AgentsTable`) and per-(person, workspace) start-screen
//   toggles (`TogglesTable`).
// - `SideAgentToolsKind` (`pasky.side-agents.tools`): AgentTools configuration Thing with switches and server-brokered
//   `start`, `send`, `status`, `stop`, `list`, and `archive` methods (creating child sessions in the same Project and
//   opening their `a2a` inbox).
// - `SideAgentDirectory`: page-facing live directory for sidebar nesting, start-screen toggle persistence, submitted
//   messages naming manual side agents, and orphan worktree lock inspection/reclaim.
// - `SideAgentWorker`: worker-only endpoint for reading immutable `<side_agent>` metadata, auto-provisioning worktrees
//   for sessions created with the start-screen toggle ON, awaiting slow `.pi/side-agent-start.sh` runs, and forwarding
//   child `onRunEnd` reports to the parent session.
// - Background lifecycle watcher: releases `.pi/active.lock` when a side-agent session is archived, restores/re-homes
//   its worktree when unarchived, and cleans up records on permanent removal (`SessionRemoved`).

import {
	allow,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Caller,
	type Context,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	type EpochMs,
	eq,
	forbidden,
	idOf,
	invalid,
	isChordError,
	json,
	method,
	nul,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	PluginError,
	queries,
	query,
	type Reference,
	reportError,
	SessionId,
	sessionOf,
	str,
	ThingsList,
	union,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { MANAGE, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	RolePersons,
	ServerRuntime,
	SessionAccess,
	serveSelections,
	Things,
	thingServer,
	uuidv7,
} from "@earendil-works/pi-roam/v1/server";
import { setSessionInbox } from "@earendil-works/pi-roam/v1/server/agent-to-agent";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	machineAnswer,
	reachMachine,
	scratchRootOf,
} from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults, SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	AgentKind,
	SAID_MAX,
	SessionControl,
	type SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	type ArchiveResult,
	type AutoProvisionResult,
	type ListResult,
	MAX_AGENT_DEPTH,
	type RunEndReport,
	type SendResult,
	SIDE_AGENT_SWITCHES,
	SideAgentDirectory,
	type SideAgentInfo,
	SideAgentInspect,
	SideAgentRecord,
	type SideAgentRunState,
	SideAgentSessions,
	type SideAgentToolsId,
	SideAgentToolsKind,
	SideAgentWorker,
	type StartResult,
	type StartScriptResult,
	type StatusEvent,
	type StatusResult,
	type StopResult,
} from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";
import { Switches } from "./switches.ts";
import {
	allocateWorktree,
	firstWords,
	inspectWorktreeLocks,
	reclaimWorktreeLock,
	releaseWorktreeLock,
	resolveRepoContext,
	restoreWorktree,
	runStartScript,
	writeActiveLock,
} from "./worktree.ts";

const KNOWN_SWITCHES = [...SIDE_AGENT_SWITCHES, MANAGE] as const;
const inKindOrder = (names: readonly string[]) => KNOWN_SWITCHES.filter((name) => names.includes(name));

const START_SCRIPT_FAST_WAIT_MS = 5_000;
const HINT_TTL_MS = 30_000;
const STATUS_INSPECT_TIMEOUT_MS = 5_000;
const DEFAULT_STATUS_ENTRIES = 3;
const MAX_ERROR_TAIL_CHARS = 1_000;
const REPORT_MAX_CHARS = Math.max(1_000, SAID_MAX - 256);
const RESERVED_AGENT_IDS = ["parent"] as const;

/** Run `fn` with a bounded timeout joined to `parent` so worker inspection/delivery never stalls indefinitely. */
async function withTimeout<T>(
	host: { root<R>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<R>, context?: Context): Promise<R> },
	parent: Ctx<PiRoamPrincipal>,
	ms: number,
	fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const scope = withCancel(parent);
	const timer = setTimeout(() => scope.cancel(), ms);
	try {
		return await host.root(fn, scope.context);
	} finally {
		clearTimeout(timer);
		scope.cancel();
	}
}

/** Verify on the server that `thing` is still the nearest non-hidden `SideAgentToolsKind` in effect at `session`. */
async function ensureNearestInEffect(
	session: SessionId,
	thing: SideAgentToolsId,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const list = await root.get(ThingsList, { workspace: session, kind: SideAgentToolsKind.name, from: "" });
	try {
		const watched = await list.list.watch(root);
		const rows = watched.value.rows;
		await watched.stop();
		const nearest = rows.findLast((row) => !row.hidden);
		const nearestId = nearest === undefined ? undefined : idOf(SideAgentToolsKind, nearest);
		if (nearestId !== thing) {
			throw forbidden("side-agents: these side-agent tools are no longer in effect here");
		}
	} finally {
		list.release();
	}
}

/** Resolve a target (`session` UUID or `agentId` slug) strictly within the calling session's direct children. */
async function resolveDirectChild(
	callerSession: SessionId,
	target: string,
	root: Ctx<PiRoamPrincipal>,
): Promise<SideAgentRecord> {
	const allRecords = await readAllRecords(root);
	const children = allRecords.filter((rec) => rec.parentSession === callerSession);

	const bySession = children.find((rec) => rec.session === target);
	if (bySession !== undefined) return bySession;

	const byAgentId = children.filter((rec) => rec.agentId === target);
	if (byAgentId.length === 1) return byAgentId[0]!;
	if (byAgentId.length > 1) {
		const ids = byAgentId.map((rec) => rec.session).join(", ");
		throw invalid(
			"args",
			`side-agents: ambiguous target "${target}" matches multiple children (${ids}); pass the session ID`,
		);
	}

	throw forbidden(`side-agents: "${target}" is not a direct child side agent spawned by this session`);
}

/** Resolve a target for `send` or `status`: either `"parent"` (caller's direct parent) or a direct child. */
async function resolveSendOrStatusTarget(
	callerSession: SessionId,
	target: string,
	root: Ctx<PiRoamPrincipal>,
): Promise<{ readonly session: SessionId; readonly record: SideAgentRecord | null; readonly isParent: boolean }> {
	if (target === "parent") {
		const selfRec = await readOneRecord(callerSession, root);
		if (selfRec === null || selfRec.parentSession === null) {
			throw forbidden("side-agents: this session has no parent session");
		}
		const parentRec = await readOneRecord(selfRec.parentSession, root);
		return { session: selfRec.parentSession, record: parentRec, isParent: true };
	}
	const child = await resolveDirectChild(callerSession, target, root);
	return { session: child.session, record: child, isParent: false };
}

/** Format a compact, bounded auto-report envelope delivered to a side agent's parent session. */
function formatRunEndReport(record: SideAgentRecord, report: RunEndReport): string {
	const outcome = report.kind === "answered" ? "answered" : report.reason === "aborted" ? "stopped" : "failed";
	const header = `[side-agent ${record.agentId} · ${outcome} · branch ${record.branch} · session ${record.session}]`;

	let full: string;
	if (report.kind === "answered") {
		const body = report.text?.trim();
		full = `${header}\n\n${body && body.length > 0 ? body : "(no text response)"}`;
	} else {
		const reasonText = `${report.reason ?? "unknown"}${report.detail ? `: ${report.detail}` : ""}`;
		const lines: string[] = [header, "", `Run ended without an answer (${reasonText}).`];

		if (report.events && report.events.length > 0) {
			lines.push("", "Recent entries:");
			let used = 0;
			for (const ev of report.events) {
				const line = `- [${ev.kind}] ${ev.summary}`;
				if (used + line.length > MAX_ERROR_TAIL_CHARS) break;
				lines.push(line);
				used += line.length;
			}
		}
		full = lines.join("\n");
	}

	if (full.length <= REPORT_MAX_CHARS) return full;
	const suffix = "\n\n[truncated]";
	return `${full.slice(0, REPORT_MAX_CHARS - suffix.length)}${suffix}`;
}

/** Chord SQLite table of tracked side-agent sessions. */
const AgentsTable = sideAgentsPlugin.table("agents", {
	version: 1,
	columns: {
		session: SessionId,
		record: json(SideAgentRecord, { version: 1 }),
	},
	key: ["session"],
});

/** Chord SQLite table of per-(person, workspace) start-screen "Side agent (worktree)" toggles. */
const TogglesTable = sideAgentsPlugin.table("toggles", {
	version: 1,
	columns: {
		key: str(),
		enabled: bool(),
	},
	key: ["key"],
});

/** Server-internal local store wrapping `AgentsTable` and `TogglesTable` (exported for tests). */
export const SideAgentStore = sideAgentsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		agents: queries(SideAgentRecord, {
			all: obj({}),
			one: obj({ session: SessionId }),
		}),
		listAll: method(obj({}), arr(SideAgentRecord)),
		getOne: method(obj({ session: SessionId }), union([SideAgentRecord, nul()])),
		putAgent: method(obj({ record: SideAgentRecord }), SideAgentRecord),
		removeAgent: method(obj({ session: SessionId })),
		setArchived: method(obj({ session: SessionId, archived: bool() })),
		updateWorktree: method(obj({ session: SessionId, worktreePath: str() })),
		getToggle: method(obj({ key: str() }), obj({ enabled: bool() })),
		setToggle: method(obj({ key: str(), enabled: bool() }), obj({ enabled: bool() })),
	},
});

const NO_ACCESS = deny("side-agents: not admitted");
const OTHER_WORKER = deny("side-agents: a worker reaches only its own side-agent state");

/** Per-repository async mutex so concurrent allocations never race on slot selection. */
const repoLocks = new Map<string, Promise<unknown>>();
async function withRepoLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
	const prev = repoLocks.get(key) ?? Promise.resolve();
	let release!: () => void;
	const next = new Promise<void>((resolve) => {
		release = resolve;
	});
	const chained = prev.catch(() => {}).then(() => next);
	repoLocks.set(key, chained);
	try {
		await prev.catch(() => {});
		return await fn();
	} finally {
		release();
		if (repoLocks.get(key) === chained) repoLocks.delete(key);
	}
}

/** In-flight `.pi/side-agent-start.sh` promises for auto-provisioned sessions. */
const pendingStartScripts = new Map<SessionId, Promise<StartScriptResult>>();

/** Messages submitted on the start screen, kept briefly to name their side agents (`${person}:${workspace}`). */
const pendingHints = new Map<string, { readonly hint: string; readonly at: number }>();

/** Sessions already evaluated by `autoProvision` and determined not to be side agents. */
const skippedAutoProvision = new Set<SessionId>();

/** Worktree paths and sessions currently running `.pi/side-agent-start.sh` / kickoff outside `withRepoLock`. */
const provisioningSlots = new Set<string>();
const provisioningSessions = new Set<SessionId>();

/** Consume a recently submitted message for `(person, workspace)` if within TTL. */
function takePendingHint(person: string, workspace: WorkspaceId): string | undefined {
	const key = `${person}:${workspace}`;
	const entry = pendingHints.get(key);
	if (entry === undefined) return undefined;
	pendingHints.delete(key);
	if (Date.now() - entry.at > HINT_TTL_MS) return undefined;
	const trimmed = entry.hint.trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

/** Read a live session's workspace info and summary as the server; returns `null` if archived/removed. */
async function readLiveWorkspace(
	session: SessionId,
	root: Ctx<PiRoamPrincipal>,
): Promise<{
	readonly name: string;
	readonly parent: WorkspaceId | null;
	readonly isPrivate: boolean;
	readonly summary: SessionSummary | null;
} | null> {
	let ws: Reference<typeof Workspace>;
	try {
		ws = await root.get(Workspace, { workspace: session });
	} catch (error) {
		if (isChordError(error, "forbidden")) return null;
		throw error;
	}
	try {
		const info = await until(ws.info, (value) => value !== undefined, root);
		if (info.kind !== SessionWorkspace.name) return null;
		const present = withTicks(ws, "present");
		const activity =
			present !== undefined ? await until(present.activity, (value) => value !== undefined, root) : null;
		return {
			name: info.name,
			parent: info.present ? info.parent : null,
			isPrivate: info.present && info.private,
			summary: (activity?.summary as SessionSummary | null) ?? null,
		};
	} catch (error) {
		if (isChordError(error, "forbidden")) return null;
		throw error;
	} finally {
		ws.release();
	}
}

/** Read a session's agent thing location & model as the server. */
async function readSessionAgent(
	session: SessionId,
	root: Ctx<PiRoamPrincipal>,
): Promise<{
	readonly agentThing: string;
	readonly location: { readonly machine: MachineId; readonly folder: string } | null;
	readonly model: ModelChoice | null;
} | null> {
	const access = await root.get(SessionAccess, { session, callerKey: callerKey({ kind: "server" }) });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, root);
		if (answer === null) return null;
		const agent = await root.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			const location = await until(agent.location, (value) => value !== undefined, root);
			const model = await until(agent.model, (value) => value !== undefined, root);
			return { agentThing: answer.agentThing, location, model };
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

/** Archive a session through its parent place's Move, as the server. */
async function archiveSession(session: SessionId, parent: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const above = await root.get(Workspace, { workspace: parent });
	try {
		await withTicks(above, "move")!.archiveWorkspace({ workspace: session, archived: true }, root);
	} finally {
		above.release();
	}
}

/** Move a session's location as the server (updates both main conversation and session default). */
async function moveSessionLocation(
	session: SessionId,
	location: { readonly machine: MachineId; readonly folder: string },
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const access = await root.get(SessionAccess, { session, callerKey: callerKey({ kind: "server" }) });
	try {
		const answer = await until(access.answer, (value) => value !== undefined, root);
		if (answer === null) throw new Error(`Session ${session} has no live agent thing`);
		const agent = await root.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
		try {
			await withTicks(agent, "configure")!.moveLocation({ location }, root);
		} finally {
			agent.release();
		}
	} finally {
		access.release();
	}
}

/** Read all tracked side-agent records from `SideAgentStore`. */
async function readAllRecords(root: Ctx<PiRoamPrincipal>): Promise<readonly SideAgentRecord[]> {
	const store = await root.get(SideAgentStore, {});
	return store.listAll({}, root);
}

/** Read a single side-agent record by session ID. */
async function readOneRecord(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<SideAgentRecord | null> {
	const store = await root.get(SideAgentStore, {});
	return store.getOne({ session }, root);
}

/** Compute the set of worktree paths that must not be recycled (active nested parents + slots mid-provisioning). */
function protectedParentPaths(records: readonly SideAgentRecord[]): Set<string> {
	const protectedSet = new Set<string>(provisioningSlots);
	for (const rec of records) {
		if (!rec.archived && rec.depth >= 2) {
			protectedSet.add(rec.parentRepo);
		}
	}
	return protectedSet;
}

/** Resolve a `MachineHost` for `(workspace, machine)` as the server. */
async function reachHostOrThrow(
	keep: MachineKeep,
	workspace: WorkspaceId,
	machine: MachineId,
	root: Ctx<PiRoamPrincipal>,
): Promise<MachineHost> {
	const things = await root.get(Things, {});
	const machineHost = await reachMachine(things, keep, workspace, machine, root);
	if (machineHost === undefined) {
		throw new PluginError(
			sideAgentsPlugin.id("machine-unavailable"),
			`Side agents: machine ${machine} cannot be reached from this workspace.`,
		);
	}
	return machineHost;
}

/** Enrich a `SideAgentRecord` with its current workspace name and run state. */
async function enrichRecord(record: SideAgentRecord, root: Ctx<PiRoamPrincipal>): Promise<SideAgentInfo> {
	if (record.archived) {
		return {
			session: record.session,
			name: record.agentId,
			agentId: record.agentId,
			parentSession: record.parentSession,
			parentAgentId: record.parentAgentId,
			depth: record.depth,
			worktreePath: record.worktreePath,
			branch: record.branch,
			parentBranch: record.parentBranch,
			state: "archived",
			archived: true,
			createdAt: record.createdAt,
		};
	}
	const live = await readLiveWorkspace(record.session, root);
	if (live === null) {
		return {
			session: record.session,
			name: record.agentId,
			agentId: record.agentId,
			parentSession: record.parentSession,
			parentAgentId: record.parentAgentId,
			depth: record.depth,
			worktreePath: record.worktreePath,
			branch: record.branch,
			parentBranch: record.parentBranch,
			state: "archived",
			archived: true,
			createdAt: record.createdAt,
		};
	}
	const run: SideAgentRunState = live.summary?.run ?? "idle";
	return {
		session: record.session,
		name: live.name,
		agentId: record.agentId,
		parentSession: record.parentSession,
		parentAgentId: record.parentAgentId,
		depth: record.depth,
		worktreePath: record.worktreePath,
		branch: record.branch,
		parentBranch: record.parentBranch,
		state: run,
		archived: false,
		createdAt: record.createdAt,
	};
}

/** Determine whether `folder` lies inside `machineHost`'s scratch root. */
function isInScratchRoot(machineHost: MachineHost, folder: string): boolean {
	const scratch = scratchRootOf(machineHost).replace(/\/+$/, "");
	const clean = folder.replace(/\/+$/, "");
	return clean === scratch || clean.startsWith(`${scratch}/`);
}

export default defineFacet((host, self) => {
	serveSelections(host, [SideAgentSessions]);

	// 1) Server-local SQLite store for side-agent records and per-project toggles.
	host.serve(SideAgentStore, (_params, own) => {
		const agents = own.table(AgentsTable);
		const toggles = own.table(TogglesTable);
		return {
			agents: own.queries(
				agents,
				{ reads: ["record"], map: ({ record }) => record },
				{
					all: (_args: Record<string, never>) => query(AgentsTable),
					one: ({ session }: { session: SessionId }) =>
						query(AgentsTable).where((row) => eq(row.session, session)),
				},
			),
			listAll: (_args, ctx) =>
				own.tx(async (tx) => {
					const out: SideAgentRecord[] = [];
					for await (const row of tx.rows(agents, query(AgentsTable))) {
						out.push(row.record);
					}
					return out;
				}, ctx),
			getOne: ({ session }, ctx) =>
				own.tx(async (tx) => {
					const row = await tx.get(agents, { session });
					return row?.record ?? null;
				}, ctx),
			putAgent: ({ record }, ctx) =>
				own.tx(async (tx) => {
					tx.put(agents, { session: record.session, record });
					return record;
				}, ctx),
			removeAgent: ({ session }, ctx) =>
				own.tx(async (tx) => {
					tx.delete(agents, { session });
					return null;
				}, ctx),
			setArchived: ({ session, archived }, ctx) =>
				own.tx(async (tx) => {
					const existing = await tx.get(agents, { session });
					if (existing !== undefined && existing.record.archived !== archived) {
						tx.put(agents, { session, record: { ...existing.record, archived } });
					}
					return null;
				}, ctx),
			updateWorktree: ({ session, worktreePath }, ctx) =>
				own.tx(async (tx) => {
					const existing = await tx.get(agents, { session });
					if (existing !== undefined && existing.record.worktreePath !== worktreePath) {
						tx.put(agents, { session, record: { ...existing.record, worktreePath } });
					}
					return null;
				}, ctx),
			getToggle: ({ key }, ctx) =>
				own.tx(async (tx) => {
					const row = await tx.get(toggles, { key });
					return { enabled: row?.enabled ?? false };
				}, ctx),
			setToggle: ({ key, enabled }, ctx) =>
				own.tx(async (tx) => {
					tx.put(toggles, { key, enabled });
					return { enabled };
				}, ctx),
		};
	});

	// 2) Permanent session removal cleanup: release worktree lock and remove record.
	self.contribute(SessionRemoved, async (session, ctx) => {
		pendingStartScripts.delete(session);
		skippedAutoProvision.delete(session);
		const record = await readOneRecord(session, ctx);
		if (record === null) return;
		// Best-effort lock release; we can reach the machine via MachineConnections from a runtime lookup if needed.
		const store = await ctx.get(SideAgentStore, {});
		await store.removeAgent({ session }, ctx);
	});

	// 3) AgentTools thing (`pasky.side-agents.tools`) with brokered `start`, `send`, `status`, `stop`, `list`, and `archive`.
	thingServer(host, SideAgentToolsKind, {
		values: [Switches],
		implement: ({ thing, caller, self: own }) => {
			const switches = Switches.at(own, thing);
			const runtime = own.registry(ServerRuntime);
			const connections = own.registry(MachineConnections);

			const ensureAgentCaller = (): SessionId => {
				if (caller.kind !== "agent") {
					throw forbidden("side-agents: this tool is only available to a session's agents");
				}
				return caller.session;
			};

			const ensureSwitchOn = (toolName: (typeof SIDE_AGENT_SWITCHES)[number]): void => {
				if (switches.value.value.includes(toolName)) {
					throw forbidden(`side-agents: tool "${toolName}" is switched off here`);
				}
			};

			return {
				disabled: () => own.derive([switches.value], ([off]) => inKindOrder(off)),
				switchTool: async ({ tool, on }, ctx) => {
					let written: (typeof KNOWN_SWITCHES)[number][] = [];
					await switches.update((off) => {
						written = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},

				start: async ({ description, branchHint, model }, ctx): Promise<StartResult> => {
					const parentSession = ensureAgentCaller();
					ensureSwitchOn("start");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(parentSession, thing, root);
						const parentWs = await readLiveWorkspace(parentSession, root);
						if (parentWs === null) throw forbidden("side-agents: calling session is not live");
						const parentWorkspace = parentWs.parent ?? PI_WORKSPACE;

						const parentAgent = await readSessionAgent(parentSession, root);
						if (parentAgent === null || parentAgent.location === null) {
							throw new PluginError(
								sideAgentsPlugin.id("no-location"),
								"Side agents: this session has no working folder.",
							);
						}
						const { machine, folder } = parentAgent.location;

						// Check the calling agent has Work on the target machine.
						const things = await root.get(Things, {});
						const mAnswer = await machineAnswer(things, parentSession, machine, caller, root);
						checkMachine(machine, caller, mAnswer);

						const parentRecord = await readOneRecord(parentSession, root);
						const depth = (parentRecord?.depth ?? 0) + 1;
						if (depth > MAX_AGENT_DEPTH) {
							throw new PluginError(
								sideAgentsPlugin.id("max-depth"),
								`Side agents: maximum nesting depth (${MAX_AGENT_DEPTH}) reached; great-grandchildren cannot spawn further side agents.`,
							);
						}

						const machineHost = await reachHostOrThrow(connections.value, parentSession, machine, root);
						const repo = await resolveRepoContext(machineHost.env, folder, root, parentRecord?.repoRoot);
						if (repo === null) {
							throw new PluginError(
								sideAgentsPlugin.id("not-git"),
								`Side agents: ${folder} is not inside a git repository.`,
							);
						}

						const parentBranch = depth >= 2 ? (parentRecord?.branch ?? repo.currentBranch) : "";
						const chosenModel = model ?? parentAgent.model ?? undefined;

						// Hold the repo lock only while allocating the slot, creating the workspace, writing the lock, and storing the record
						// so parallel `start` calls run `.pi/side-agent-start.sh` concurrently. Reserve the slot in `provisioningSlots`
						// until bootstrap & kickoff finish so no archive/reallocation can recycle it mid-bootstrap.
						const { childSession, record, allocWarnings } = await withRepoLock(
							`${machine}:${repo.mainRepoRoot}`,
							async () => {
								const allRecords = await readAllRecords(root);
								const existingIds = new Set<string>([
									...RESERVED_AGENT_IDS,
									...allRecords
										.filter((r) => r.repoRoot === repo.mainRepoRoot)
										.map((r) => r.agentId.toLowerCase()),
								]);
								const protectedPaths = protectedParentPaths(allRecords);

								const allocated = await allocateWorktree(
									machineHost.env,
									{
										repo,
										hint: branchHint,
										existingAgentIds: existingIds,
										protectedWorktreePaths: protectedPaths,
										session: "" as SessionId,
										parentSession,
										parentAgentId: parentRecord?.agentId ?? null,
										depth,
										parentBranch,
									},
									root,
								);

								// Create the child session workspace inside `parentWorkspace` pointed directly at the worktree.
								let createdSession: SessionId;
								const parentPlace = await root.get(Workspace, { workspace: parentWorkspace });
								try {
									const makeTick = withTicks(parentPlace, "make");
									if (makeTick === undefined) {
										throw forbidden("side-agents: server cannot create session in parent workspace");
									}
									const made = await makeTick.makeWorkspace(
										{
											kind: SessionWorkspace.name,
											name: allocated.agentId,
											input: {
												location: {
													kind: "folder",
													location: { machine, folder: allocated.worktreePath },
												},
												...(chosenModel !== undefined ? { model: chosenModel } : {}),
											},
										},
										root,
									);
									createdSession = sessionOf(made.workspace);
								} catch (error) {
									await releaseWorktreeLock(machineHost.env, allocated.worktreePath, "" as SessionId, root);
									throw error;
								} finally {
									parentPlace.release();
								}

								const now = Date.now() as EpochMs;
								const createdRecord: SideAgentRecord = {
									session: createdSession,
									agentId: allocated.agentId,
									parentSession,
									parentAgentId: parentRecord?.agentId ?? null,
									depth,
									workspace: parentWorkspace,
									machine,
									repoRoot: allocated.mainRepoRoot,
									parentRepo: allocated.parentRepo,
									parentBranch: allocated.parentBranch,
									worktreePath: allocated.worktreePath,
									branch: allocated.branch,
									archived: false,
									createdAt: now,
								};

								// Stamp the real session id into `.pi/active.lock` and persist record before releasing repo lock.
								await writeActiveLock(
									machineHost.env,
									allocated.worktreePath,
									{
										agentId: createdRecord.agentId,
										session: createdSession,
										parentSession,
										parentAgentId: createdRecord.parentAgentId,
										depth,
										branch: createdRecord.branch,
										repoRoot: createdRecord.repoRoot,
										parentRepo: createdRecord.parentRepo,
										parentBranch: createdRecord.parentBranch,
										startedAt: new Date(now).toISOString(),
									},
									root,
								);
								const store = await root.get(SideAgentStore, {});
								await store.putAgent({ record: createdRecord }, root);

								provisioningSlots.add(createdRecord.worktreePath);
								provisioningSessions.add(createdSession);

								return {
									childSession: createdSession,
									record: createdRecord,
									allocWarnings: allocated.warnings,
								};
							},
						);

						try {
							// Ensure the child's agent-to-agent inbox is open for compatibility with peer A2A workflows.
							try {
								await setSessionInbox(childSession, "open", root);
							} catch (error) {
								reportError("side-agents: failed to open child a2a inbox", error, root);
							}

							// Run `.pi/side-agent-start.sh` before kicking off the child LLM.
							const startScript = await runStartScript(
								machineHost.env,
								{
									mainRepoRoot: record.repoRoot,
									parentRepo: record.parentRepo,
									parentBranch: record.parentBranch,
									worktreePath: record.worktreePath,
									agentId: record.agentId,
									depth,
								},
								root,
							);
							const warnings = [...allocWarnings];
							if (!startScript.ok) {
								warnings.push(startScript.error ?? ".pi/side-agent-start.sh failed");
							}

							// Recheck liveness before kickoff in case the child was archived/removed while bootstrap ran.
							const stillLive = await readLiveWorkspace(childSession, root);
							if (stillLive !== null) {
								const control = await root.get(SessionControl, { session: childSession });
								try {
									await control.send(
										{
											text: description,
											requestId: `side-agent-kickoff:${childSession}:${uuidv7()}`,
											author: { kind: "agent", session: parentSession, name: parentWs.name },
											whenBusy: "followUp",
										},
										root,
									);
								} finally {
									control.release();
								}
							} else {
								warnings.push("Child session was archived or removed before kickoff could be delivered.");
							}

							return {
								session: childSession,
								agentId: record.agentId,
								depth,
								worktreePath: record.worktreePath,
								branch: record.branch,
								parentBranch: record.parentBranch,
								warnings,
							};
						} finally {
							provisioningSlots.delete(record.worktreePath);
							provisioningSessions.delete(childSession);
						}
					}, ctx);
				},

				send: async ({ target, message, steer }, ctx): Promise<SendResult> => {
					const callerSession = ensureAgentCaller();
					ensureSwitchOn("send");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(callerSession, thing, root);
						const callerWs = await readLiveWorkspace(callerSession, root);
						if (callerWs === null) throw forbidden("side-agents: calling session is not live");

						const resolved = await resolveSendOrStatusTarget(callerSession, target, root);
						const targetWs = await readLiveWorkspace(resolved.session, root);
						if (targetWs === null) {
							throw invalid("args", `side-agents: target session "${target}" is archived or no longer live`);
						}

						const control = await root.get(SessionControl, { session: resolved.session });
						try {
							await control.send(
								{
									text: message,
									requestId: `side-agent-send:${callerSession}:${uuidv7()}`,
									author: { kind: "agent", session: callerSession, name: callerWs.name },
									whenBusy: steer === false ? "followUp" : "steer",
								},
								root,
							);
						} finally {
							control.release();
						}

						return {
							session: resolved.session,
							agentId: resolved.record?.agentId ?? null,
							sent: true,
						};
					}, ctx);
				},

				status: async ({ target, entries }, ctx): Promise<StatusResult> => {
					const callerSession = ensureAgentCaller();
					ensureSwitchOn("status");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(callerSession, thing, root);
						const resolved = await resolveSendOrStatusTarget(callerSession, target, root);
						const live = await readLiveWorkspace(resolved.session, root);

						const base = {
							session: resolved.session,
							agentId: resolved.record?.agentId ?? null,
							name: live?.name ?? resolved.record?.agentId ?? resolved.session,
							branch: resolved.record?.branch ?? null,
							worktreePath: resolved.record?.worktreePath ?? null,
						};

						if (live === null || resolved.record?.archived) {
							return {
								...base,
								state: "archived" as const,
								archived: true,
								events: [],
							};
						}

						const summaryState: SideAgentRunState = live.summary?.run ?? "idle";
						try {
							const tail = await withTimeout(
								runtime.value.host,
								root,
								STATUS_INSPECT_TIMEOUT_MS,
								async (bounded) => {
									const inspect = await bounded.get(SideAgentInspect, { session: resolved.session });
									try {
										return await inspect.tail({ entries: entries ?? DEFAULT_STATUS_ENTRIES }, bounded);
									} finally {
										inspect.release();
									}
								},
							);
							return {
								...base,
								state: tail.state,
								archived: false,
								...(tail.turns !== undefined ? { turns: tail.turns } : {}),
								events: tail.events as StatusEvent[],
							};
						} catch {
							return {
								...base,
								state: summaryState,
								archived: false,
								events: [],
								workerUnavailable: true,
							};
						}
					}, ctx);
				},

				stop: async ({ target }, ctx): Promise<StopResult> => {
					const callerSession = ensureAgentCaller();
					ensureSwitchOn("stop");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(callerSession, thing, root);
						const child = await resolveDirectChild(callerSession, target, root);
						const live = await readLiveWorkspace(child.session, root);
						if (live === null) {
							return { session: child.session, agentId: child.agentId, stopped: false };
						}
						const control = await root.get(SessionControl, { session: child.session });
						try {
							const res = await control.stop({}, root);
							return { session: child.session, agentId: child.agentId, stopped: res.stopped };
						} finally {
							control.release();
						}
					}, ctx);
				},

				list: async (_args, ctx): Promise<ListResult> => {
					const callerSession = ensureAgentCaller();
					ensureSwitchOn("list");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(callerSession, thing, root);
						const allRecords = await readAllRecords(root);
						const selfRec = allRecords.find((r) => r.session === callerSession) ?? null;

						// Scope `all` to the same repository (if self is a side agent) or same workspace.
						const callerWs = await readLiveWorkspace(callerSession, root);
						const callerWorkspace = callerWs?.parent ?? PI_WORKSPACE;
						const scoped =
							selfRec !== null
								? allRecords.filter((r) => r.repoRoot === selfRec.repoRoot)
								: allRecords.filter(
										(r) => r.workspace === callerWorkspace || r.parentSession === callerSession,
									);

						const enriched = await Promise.all(scoped.map((rec) => enrichRecord(rec, root)));
						const bySession = new Map(enriched.map((info) => [info.session, info]));
						const selfInfo = bySession.get(callerSession) ?? null;
						const parentInfo =
							selfRec?.parentSession != null ? (bySession.get(selfRec.parentSession) ?? null) : null;
						const children = enriched.filter((info) => info.parentSession === callerSession);

						return {
							self: selfInfo,
							parent: parentInfo,
							children,
							all: enriched,
						};
					}, ctx);
				},

				archive: async ({ sessions }, ctx): Promise<ArchiveResult> => {
					const callerSession = ensureAgentCaller();
					ensureSwitchOn("archive");
					return runtime.value.host.root(async (root) => {
						await ensureNearestInEffect(callerSession, thing, root);
						const archived: SessionId[] = [];
						const refused: { session: SessionId; reason: string }[] = [];
						for (const session of new Set(sessions)) {
							// The server archives on the caller's behalf, so spawning the session is what authorizes it.
							const record = await readOneRecord(session, root);
							if (record === null || record.parentSession !== callerSession) {
								refused.push({ session, reason: "not a side agent this session spawned" });
								continue;
							}
							const live = await readLiveWorkspace(session, root);
							if (live === null) {
								archived.push(session);
							} else if (provisioningSessions.has(session)) {
								refused.push({ session, reason: "still provisioning: wait for startup to finish first" });
							} else if (live.summary?.run === "busy" || (live.summary?.busy ?? 0) > 0) {
								refused.push({ session, reason: "still busy: stop it or wait for it first" });
							} else if (live.parent === null) {
								refused.push({ session, reason: "has no parent place to archive it in" });
							} else {
								try {
									// The lifecycle watcher then marks the record and releases `.pi/active.lock`.
									await archiveSession(session, live.parent, root);
									archived.push(session);
								} catch (error) {
									refused.push({ session, reason: error instanceof Error ? error.message : String(error) });
								}
							}
						}
						return { archived, refused };
					}, ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing, inKindOrder(input.disabled), ctx);
		},
	});

	// 4) Page-facing live directory (`SideAgentDirectory`).
	host.serve(
		SideAgentDirectory,
		(_params, _principal, _admitted, own) => {
			const store = own.get(SideAgentStore, {});
			const runtime = own.registry(ServerRuntime);
			const connections = own.registry(MachineConnections);
			const allQuery = own.liveQuery(store.agents.all, {}, { first: 500 });

			const personOf = (ctx: Ctx<PiRoamPrincipal>): string => {
				const p = ctx.principal as PiRoamPrincipal;
				if (p.kind !== "person") throw forbidden("side-agents: person principal required");
				return p.person;
			};

			return {
				records: () => own.derive([allQuery], ([page]) => [...page.rows].sort((a, b) => b.createdAt - a.createdAt)),

				getToggle: ({ workspace }, ctx) => {
					const person = personOf(ctx);
					return store.getToggle({ key: `${person}:${workspace}` }, ctx);
				},

				setToggle: ({ workspace, enabled }, ctx) => {
					const person = personOf(ctx);
					return store.setToggle({ key: `${person}:${workspace}`, enabled }, ctx);
				},

				setPendingHint: async ({ workspace, hint }, ctx) => {
					const person = personOf(ctx);
					pendingHints.set(`${person}:${workspace}`, { hint, at: Date.now() });
					return null;
				},

				inspectLocks: async ({ workspace }, ctx) => {
					const principal = ctx.principal as PiRoamPrincipal;
					const caller: Caller =
						principal.kind === "person" ? { kind: "person", person: principal.person } : { kind: "server" };
					return runtime.value.host.root(async (root) => {
						const defaults = await nearestDefaults(workspace, root);
						if (defaults.location?.kind !== "folder") {
							return { repoRoot: "", slots: [] };
						}
						const { machine, folder } = defaults.location.location;
						const things = await root.get(Things, {});
						if (caller.kind !== "server") {
							checkMachine(machine, caller, await machineAnswer(things, workspace, machine, caller, root));
						}
						const machineHost = await reachHostOrThrow(connections.value, workspace, machine, root);
						const allRecords = await readAllRecords(root);
						const activeIds = new Set(allRecords.filter((r) => !r.archived).map((r) => r.session));
						const res = await inspectWorktreeLocks(machineHost.env, folder, activeIds, root);
						return { repoRoot: res.repoRoot, slots: [...res.slots] };
					}, ctx);
				},

				reclaimLock: async ({ workspace, worktreePath }, ctx) => {
					const principal = ctx.principal as PiRoamPrincipal;
					const caller: Caller =
						principal.kind === "person" ? { kind: "person", person: principal.person } : { kind: "server" };
					return runtime.value.host.root(async (root) => {
						const defaults = await nearestDefaults(workspace, root);
						if (defaults.location?.kind !== "folder") {
							throw invalid("args", "side-agents: workspace has no folder default");
						}
						const { machine, folder } = defaults.location.location;
						const things = await root.get(Things, {});
						if (caller.kind !== "server") {
							checkMachine(machine, caller, await machineAnswer(things, workspace, machine, caller, root));
						}
						const machineHost = await reachHostOrThrow(connections.value, workspace, machine, root);
						const removed = await reclaimWorktreeLock(machineHost.env, folder, worktreePath, root);
						return { removed };
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) => {
				if (principal.kind === "server" || principal.kind === "person") {
					return constant(allow({ granted: ["use"] as const }));
				}
				return constant(NO_ACCESS);
			},
		},
	);

	// 5) Worker-only endpoint (`SideAgentWorker`): immutable `<side_agent>` record + auto-provisioning for toggled manual starts.
	host.serve(
		SideAgentWorker,
		({ session }, _principal, _admitted, own) => {
			const store = own.get(SideAgentStore, {});
			const runtime = own.registry(ServerRuntime);
			const connections = own.registry(MachineConnections);
			const oneQuery = own.liveQuery(store.agents.one, { session }, { first: 1 });

			return {
				record: own.derive([oneQuery], ([page]) => page.rows[0] ?? null),

				autoProvision: async ({ machine, folder }, ctx): Promise<AutoProvisionResult> => {
					return runtime.value.host.root(async (root) => {
						const existing = await readOneRecord(session, root);
						if (existing !== null) {
							return {
								provisioned: false,
								record: existing,
								startScriptPending: pendingStartScripts.has(session),
							};
						}
						if (skippedAutoProvision.has(session)) {
							return { provisioned: false, record: null, startScriptPending: false };
						}

						const live = await readLiveWorkspace(session, root);
						if (live === null) {
							return { provisioned: false, record: null, startScriptPending: false };
						}
						// Never auto-provision an existing session that already answered.
						if (live.summary !== null && live.summary.answeredAt > 0) {
							skippedAutoProvision.add(session);
							return { provisioned: false, record: null, startScriptPending: false };
						}

						const parentWorkspace = live.parent ?? PI_WORKSPACE;

						// Find the person(s) with a direct role on this session (the creator) and check their toggle for `parentWorkspace`.
						const rolesRef = await root.get(RolePersons, { workspace: session });
						let enabledPerson: string | undefined;
						try {
							const persons = await until(rolesRef.persons, (value) => value !== undefined, root);
							for (const person of persons) {
								const toggle = await store.getToggle({ key: `${person}:${parentWorkspace}` }, root);
								if (toggle.enabled) {
									enabledPerson = person;
									break;
								}
							}
						} finally {
							rolesRef.release();
						}

						if (enabledPerson === undefined) {
							skippedAutoProvision.add(session);
							return { provisioned: false, record: null, startScriptPending: false };
						}

						const machineHost = await reachHostOrThrow(connections.value, session, machine, root);
						// Scratch folders or non-git folders cleanly bypass side-agent worktree provisioning.
						if (isInScratchRoot(machineHost, folder)) {
							skippedAutoProvision.add(session);
							return { provisioned: false, record: null, startScriptPending: false };
						}

						const repo = await resolveRepoContext(machineHost.env, folder, root);
						if (repo === null) {
							skippedAutoProvision.add(session);
							return { provisioned: false, record: null, startScriptPending: false };
						}

						const standIn = live.name === "" || live.name === "Session" || live.name === "New session";
						const message = takePendingHint(enabledPerson, parentWorkspace) ?? (standIn ? "" : live.name);
						const hint = firstWords(message) || "task";

						const record = await withRepoLock(`${machine}:${repo.mainRepoRoot}`, async () => {
							// Double-check inside lock in case a concurrent call already provisioned.
							const again = await readOneRecord(session, root);
							if (again !== null) return again;

							const allRecords = await readAllRecords(root);
							const existingIds = new Set<string>([
								...RESERVED_AGENT_IDS,
								...allRecords
									.filter((r) => r.repoRoot === repo.mainRepoRoot)
									.map((r) => r.agentId.toLowerCase()),
							]);
							const protectedPaths = protectedParentPaths(allRecords);

							const allocated = await allocateWorktree(
								machineHost.env,
								{
									repo,
									hint,
									existingAgentIds: existingIds,
									protectedWorktreePaths: protectedPaths,
									session,
									parentSession: null,
									parentAgentId: null,
									depth: 1,
									parentBranch: "",
								},
								root,
							);

							const created: SideAgentRecord = {
								session,
								agentId: allocated.agentId,
								parentSession: null,
								parentAgentId: null,
								depth: 1,
								workspace: parentWorkspace,
								machine,
								repoRoot: allocated.mainRepoRoot,
								parentRepo: allocated.parentRepo,
								parentBranch: "",
								worktreePath: allocated.worktreePath,
								branch: allocated.branch,
								archived: false,
								createdAt: Date.now() as EpochMs,
							};

							await store.putAgent({ record: created }, root);
							await moveSessionLocation(session, { machine, folder: allocated.worktreePath }, root);
							return created;
						});

						// Kick off `.pi/side-agent-start.sh`: await up to 5s inside `ready()`, else hand off to `beforeRequest`.
						const startPromise = runStartScript(
							machineHost.env,
							{
								mainRepoRoot: record.repoRoot,
								parentRepo: record.parentRepo,
								parentBranch: record.parentBranch,
								worktreePath: record.worktreePath,
								agentId: record.agentId,
								depth: record.depth,
							},
							BACKGROUND_CONTEXT,
						).finally(() => {
							pendingStartScripts.delete(session);
						});
						pendingStartScripts.set(session, startPromise);

						const fastResult = await Promise.race<StartScriptResult | "pending">([
							startPromise,
							new Promise<"pending">((resolve) =>
								setTimeout(() => resolve("pending"), START_SCRIPT_FAST_WAIT_MS),
							),
						]);

						if (fastResult === "pending") {
							return { provisioned: true, record, startScriptPending: true };
						}
						return {
							provisioned: true,
							record,
							startScriptPending: false,
							...(fastResult.ok ? {} : { startScriptError: fastResult.error }),
						};
					}, ctx);
				},

				awaitStartScript: async (_args, ctx): Promise<StartScriptResult> => {
					const pending = pendingStartScripts.get(session);
					if (pending === undefined) return { ok: true };
					// Respect caller abort signal while waiting (e.g. if user presses Stop).
					if (ctx.abortSignal?.aborted) {
						throw ctx.abortSignal.reason ?? new Error("Aborted");
					}
					return await new Promise<StartScriptResult>((resolve, reject) => {
						const onAbort = () => reject(ctx.abortSignal?.reason ?? new Error("Aborted"));
						ctx.abortSignal?.addEventListener("abort", onAbort, { once: true });
						pending.then(
							(res) => {
								ctx.abortSignal?.removeEventListener("abort", onAbort);
								resolve(res);
							},
							(err) => {
								ctx.abortSignal?.removeEventListener("abort", onAbort);
								reject(err);
							},
						);
					});
				},

				reportRunEnd: async (report, ctx): Promise<{ delivered: boolean; permanent?: boolean }> => {
					return runtime.value.host.root(async (root) => {
						const record = await readOneRecord(session, root);
						if (record === null || record.parentSession === null) {
							return { delivered: false, permanent: true };
						}
						const parentWs = await readLiveWorkspace(record.parentSession, root);
						if (parentWs === null) {
							return { delivered: false, permanent: true };
						}

						const text = formatRunEndReport(record, report);
						try {
							await withTimeout(runtime.value.host, root, 15_000, async (bounded) => {
								const control = await bounded.get(SessionControl, { session: record.parentSession! });
								try {
									await control.send(
										{
											text,
											requestId: `side-agent-report:${record.session}:${report.taskId}`,
											author: { kind: "plugin", plugin: sideAgentsPlugin.name, name: "side-agents" },
											whenBusy: "steer",
										},
										bounded,
									);
								} finally {
									control.release();
								}
							});
							return { delivered: true };
						} catch (error) {
							reportError(
								`side-agents: failed to deliver run-end report from ${session} to ${record.parentSession}`,
								error,
								root,
							);
							return { delivered: false };
						}
					}, ctx);
				},
			};
		},
		{
			admit: ({ session }, principal) => {
				if (principal.kind === "server") return constant(allow({}));
				if (principal.kind === "worker") {
					return constant(principal.session === session ? allow({}) : OTHER_WORKER);
				}
				return constant(NO_ACCESS);
			},
		},
	);

	// 6) Background lifecycle watcher: releases `.pi/active.lock` on Archive and restores/re-homes on Restore.
	contribute(host, sideAgentsPlugin.id("lifecycle"), (part) => {
		const runtime = part.registry(ServerRuntime);
		const connections = part.registry(MachineConnections);
		const storeRef = part.get(SideAgentStore, {});
		const allAgents = part.liveQuery(storeRef.agents.all, {}, { first: 500 });

		part.onLive(async (ctx) => {
			const watchers = new Map<SessionId, { stop(): Promise<unknown>; record: SideAgentRecord }>();

			const handleArchive = async (rec: SideAgentRecord) => {
				try {
					await runtime.value.host.root(async (root) => {
						const store = await root.get(SideAgentStore, {});
						await store.setArchived({ session: rec.session, archived: true }, root);
						try {
							const machineHost = await reachHostOrThrow(connections.value, rec.workspace, rec.machine, root);
							await releaseWorktreeLock(machineHost.env, rec.worktreePath, rec.session, root);
						} catch (error) {
							reportError(
								`side-agents: failed to release lock for archived session ${rec.session}`,
								error,
								root,
							);
						}
					}, ctx);
				} catch (error) {
					if (!ctx.abortSignal?.aborted) {
						reportError(`side-agents: archive handler failed for ${rec.session}`, error, ctx);
					}
				}
			};

			const handleRestore = async (rec: SideAgentRecord) => {
				try {
					await runtime.value.host.root(async (root) => {
						await withRepoLock(`${rec.machine}:${rec.repoRoot}`, async () => {
							const latest = await readOneRecord(rec.session, root);
							if (latest === null || !latest.archived) return;
							const machineHost = await reachHostOrThrow(
								connections.value,
								latest.workspace,
								latest.machine,
								root,
							);
							const allRecords = await readAllRecords(root);
							const protectedPaths = protectedParentPaths(allRecords);

							const restored = await restoreWorktree(
								machineHost.env,
								{
									mainRepoRoot: latest.repoRoot,
									originalWorktreePath: latest.worktreePath,
									branch: latest.branch,
									agentId: latest.agentId,
									session: latest.session,
									parentSession: latest.parentSession,
									parentAgentId: latest.parentAgentId,
									depth: latest.depth,
									parentRepo: latest.parentRepo,
									parentBranch: latest.parentBranch,
									protectedWorktreePaths: protectedPaths,
								},
								root,
							);

							const store = await root.get(SideAgentStore, {});
							if (restored.worktreePath !== latest.worktreePath) {
								await store.updateWorktree(
									{ session: latest.session, worktreePath: restored.worktreePath },
									root,
								);
								await moveSessionLocation(
									latest.session,
									{ machine: latest.machine, folder: restored.worktreePath },
									root,
								);
								// Notify the restored session that its worktree directory changed.
								try {
									const control = await root.get(SessionControl, { session: latest.session });
									try {
										await control.send(
											{
												text:
													`[side-agents] Worktree re-homed on restore: your previous slot (${restored.movedFrom}) was ` +
													`reused while archived. You are now working on branch \`${restored.branch}\` in \`${restored.worktreePath}\`. ` +
													`Use this new directory for all file paths.` +
													(restored.warnings.length > 0
														? `\n\nNotes:\n- ${restored.warnings.join("\n- ")}`
														: ""),
												requestId: `side-agent-restore:${latest.session}:${uuidv7()}`,
												author: { kind: "plugin", plugin: sideAgentsPlugin.name, name: "side-agents" },
												whenBusy: "followUp",
											},
											root,
										);
									} finally {
										control.release();
									}
								} catch (error) {
									reportError(`side-agents: failed to send restore notice to ${latest.session}`, error, root);
								}
							}
							await store.setArchived({ session: latest.session, archived: false }, root);
						});
					}, ctx);
				} catch (error) {
					if (!ctx.abortSignal?.aborted) {
						reportError(`side-agents: restore handler failed for ${rec.session}`, error, ctx);
					}
				}
			};

			const syncWatchers = async (records: readonly SideAgentRecord[]) => {
				const present = new Set(records.map((r) => r.session));
				for (const [id, entry] of watchers) {
					if (!present.has(id)) {
						watchers.delete(id);
						void entry.stop();
					}
				}
				for (const rec of records) {
					const existing = watchers.get(rec.session);
					if (existing !== undefined) {
						existing.record = rec;
						continue;
					}
					const entry = {
						record: rec,
						stop: async () => {},
					};
					watchers.set(rec.session, entry);
					try {
						// An archived session gives nobody access, so the answer changes on every archive and restore. It is only
						// the trigger: `archivedOf` decides (`WorkspaceKindOf` would not do, it keeps an archived session's kind).
						const access = await ctx.get(SessionAccess, {
							session: rec.session,
							callerKey: callerKey({ kind: "server" }),
						});
						const watch = await access.answer.watch(ctx);
						entry.stop = async () => {
							await watch.stop();
							access.release();
						};
						const react = async () => {
							try {
								const things = await ctx.get(Things, {});
								const [state] = await things.archivedOf({ workspaces: [rec.session] }, ctx);
								// A removed session is left out of the answer: its slot is free too.
								const gone = state?.archived !== false;
								const cur = entry.record;
								if (gone && !cur.archived) await handleArchive(cur);
								else if (!gone && cur.archived) await handleRestore(cur);
							} catch (error) {
								if (!ctx.abortSignal?.aborted) {
									reportError(`side-agents: failed to follow session ${rec.session}`, error, ctx);
								}
							}
						};
						watch.start(react);
						void react();
					} catch (error) {
						watchers.delete(rec.session);
						if (!ctx.abortSignal?.aborted) {
							reportError(`side-agents: failed to watch session ${rec.session}`, error, ctx);
						}
					}
				}
			};

			const listWatch = await allAgents.watch(ctx);
			try {
				listWatch.start(async (call) => {
					if (call.kind === "value") void syncWatchers(call.value.rows);
				});
				await syncWatchers(listWatch.value.rows);
				await untilAborted(ctx);
			} finally {
				await listWatch.stop();
				await Promise.allSettled([...watchers.values()].map((w) => w.stop()));
			}
		});
	});
});
