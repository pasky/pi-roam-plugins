// Worker facet for pasky.side-agents:
// - Registers ONE `thingHarness` for `SideAgentToolsKind` (`pasky__side_agents__tools`: `start`, `send`, `status`,
//   `stop`, `list`, `archive`) alongside `switchesTools` (`make`, `config`, `switch`).
// - Serves server-only `SideAgentInspect` on each session's worker for bounded transcript-tail inspection (`status`).
// - Hooks `GenerationTask.onRunEnd` on child side agents' main conversations to automatically deliver final answers,
//   errors, and stops back to their parent session via `SideAgentWorker.reportRunEnd`.
// - Resolves optional `mode` parameter on `start` directly from the nearest held `pasky.modes.modes` configuration thing
//   (soft integration: no hard plugin dependency required).
// - Contributes a prompt-cache-safe `<side_agent>` prompt section containing ONLY immutable birth facts for side-agent
//   sessions (branch, worktree, parentRepo/parentBranch, finish workflow, and parent session ID).
// - Auto-provisions worktrees inside `ready()` for brand-new sessions started from "What do you want to do?" with the
//   Side agent toggle ON (fail-fast bounded, never retried on error), and awaits slow `.pi/side-agent-start.sh` scripts
//   in `beforeRequest` (avoiding READY_MS cap).

import {
	AssistantEntry,
	agentTool,
	allow,
	arr,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	described,
	epochOf,
	forbidden,
	idOf,
	int,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginError,
	reportError,
	SessionId,
	str,
	type ThingId,
	until,
	untilAborted,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor, MANAGE, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	defineExtension,
	GenerationTask,
	hook,
	LiveDoc,
	type PromptSection,
	type RunEnd,
	type RunEndApi,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	answered,
	type CodeModeTool,
	defineTool,
	getThingWith,
	HarnessPlugins,
	type HarnessTool,
	type HeldThing,
	HeldThings,
	type Holding,
	managedPart,
	SessionHarness,
	SessionSettings,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ArchiveResult,
	ListResult,
	SendResult,
	SIDE_AGENT_SWITCHES,
	SideAgentInspect,
	type SideAgentRecord,
	type SideAgentToolsId,
	SideAgentToolsKind,
	SideAgentWorker,
	StartResult,
	type StatusEvent,
	StatusResult,
	StopResult,
} from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";

const SIDE_AGENTS_DESCRIPTION =
	"Side agents: own git worktree & session for long-running isolated work (vs subagents).";

const SIDE_AGENTS_INSTRUCTIONS =
	"Use for long-running work isolated in its own git worktree and branch (e.g. standalone features, parallel edits) " +
	"instead of hand-rolling worktrees for subagents. After setup, start and send return immediately and deliver the " +
	"child's final answer, error, or stop back automatically — finish the script and end your turn; never poll. " +
	"Use status for recent transcript entries, stop to interrupt, archive when done.";

const MODES_KIND_NAME = "pasky.modes.modes";
const AUTO_PROVISION_TIMEOUT_MS = 7_500;
const DEFAULT_TAIL_ENTRIES = 3;
const MAX_EVENT_CHARS = 500;
const MAX_ERROR_EVENT_CHARS = 300;
const MAX_TOTAL_TAIL_CHARS = 10_000;
const REPORT_RETRY_DELAYS_MS = [0, 1_000, 4_000] as const;
const SERVER_ONLY = deny("side-agents: inspect is server-only");

function truncate(text: string, max: number): string {
	const clean = text.trim();
	if (clean.length <= max) return clean;
	return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function compactArgs(args: unknown): string {
	if (args === null || args === undefined) return "";
	try {
		return truncate(JSON.stringify(args), 160);
	} catch {
		return "{…}";
	}
}

type RawEntry = Awaited<ReturnType<RunEndApi["entries"]>>["items"][number];

/** Uniformly summarize any Durable entry without a hardcoded kind whitelist, skipping thinking & binary image blobs. */
function summarizeEntry(entry: RawEntry, maxChars = MAX_EVENT_CHARS): StatusEvent {
	let at: ReturnType<typeof epochOf> | undefined;
	const parts: string[] = [];

	if (Array.isArray(entry.model) && entry.model.length > 0) {
		const author = inputAuthor(entry);
		for (const msg of entry.model as readonly Record<string, unknown>[]) {
			if (at === undefined && typeof msg.timestamp === "number") {
				at = epochOf(msg.timestamp);
			}
			const role = typeof msg.role === "string" ? msg.role : "";
			let prefix = "";
			if (role === "toolResult") {
				const toolName = typeof msg.toolName === "string" ? msg.toolName : "tool";
				prefix = `${toolName}${msg.isError === true ? " [error]" : ""}: `;
			} else if (role === "user" && author !== undefined) {
				prefix = `[${author.kind}${author.name ? `: ${author.name}` : ""}] `;
			}

			const content = msg.content;
			const msgParts: string[] = [];
			if (typeof content === "string") {
				if (content.trim() !== "") msgParts.push(content.trim());
			} else if (Array.isArray(content)) {
				for (const item of content as readonly Record<string, unknown>[]) {
					if (item.type === "text" && typeof item.text === "string" && item.text.trim() !== "") {
						msgParts.push(item.text.trim());
					} else if (item.type === "toolCall" && typeof item.name === "string") {
						msgParts.push(`${item.name}(${compactArgs(item.arguments)})`);
					} else if (item.type === "image") {
						msgParts.push("[image]");
					}
					// Skip thinking blocks.
				}
			}

			if (msgParts.length > 0) {
				parts.push(`${prefix}${msgParts.join(" | ")}`);
			} else if (role === "assistant" && typeof msg.errorMessage === "string" && msg.errorMessage.trim() !== "") {
				parts.push(`[error] ${msg.errorMessage.trim()}`);
			}
		}
	} else if (entry.data !== undefined && entry.data !== null) {
		parts.push("(non-message entry)");
	}

	const summary = truncate(parts.join("\n") || "(empty)", maxChars);
	return at !== undefined ? { at, kind: entry.kind, summary } : { kind: entry.kind, summary };
}

/** Bound total summary characters across events while preserving the newest events. */
function boundEvents(events: StatusEvent[], maxTotalChars = MAX_TOTAL_TAIL_CHARS): StatusEvent[] {
	const kept: StatusEvent[] = [];
	let total = 0;
	for (let i = events.length - 1; i >= 0; i--) {
		const ev = events[i]!;
		const size = ev.kind.length + ev.summary.length + 16;
		if (kept.length > 0 && total + size > maxTotalChars) break;
		kept.push(ev);
		total += size;
	}
	return kept.reverse();
}

type Held = { readonly value: Holding | undefined | null };

/** Softly resolve a mode name against the nearest held `pasky.modes.modes` configuration thing. */
function resolveModeFromHolding(held: Held, modeName: string): ModelChoice {
	const nearest = held.value?.things.get(MODES_KIND_NAME)?.at(-1)?.ref;
	if (nearest === undefined) {
		throw new PluginError(
			sideAgentsPlugin.id("modes-unavailable"),
			`Cannot resolve mode "${modeName}": pasky.modes is not active in this session. Pass an explicit \`model\` object instead.`,
		);
	}
	const read = withTicks(nearest as never, "read") as
		| { readonly modes?: { readonly value?: readonly { readonly name: string; readonly model: ModelChoice }[] } }
		| undefined;
	const list = read?.modes?.value ?? [];
	const target = modeName.trim().toLowerCase();
	const found = list.find((entry) => entry.name.trim().toLowerCase() === target);
	if (found === undefined) {
		const names = list.map((e) => e.name);
		const hint = names.length === 0 ? "no modes configured" : `available: ${names.join(", ")}`;
		throw new PluginError(sideAgentsPlugin.id("unknown-mode"), `Unknown mode "${modeName}" (${hint}).`);
	}
	return found.model;
}

function inEffect(held: Held): SideAgentToolsId {
	const nearest = held.value?.things.get(SideAgentToolsKind.name)?.at(-1);
	const thing = nearest === undefined ? undefined : idOf(SideAgentToolsKind, nearest);
	if (thing === undefined) throw forbidden("side-agents: no Side agents thing is in effect here");
	return thing;
}

const using = (held: Held, ctx: Ctx<PiRoamPrincipal>) => getThingWith(SideAgentToolsKind, inEffect(held), "use", ctx);

/** Build the cache-safe `<side_agent>` system prompt text from an immutable `SideAgentRecord`. */
function formatSideAgentSection(record: SideAgentRecord): string {
	const lines: string[] = [
		"You are a side-agent session working in an isolated git worktree.",
		`- Agent ID: ${record.agentId}`,
		`- Branch: ${record.branch}`,
		`- Worktree: ${record.worktreePath}`,
		`- Depth: ${record.depth}`,
		`- Main repo: ${record.repoRoot}`,
	];
	if (record.depth >= 2 && record.parentBranch !== "") {
		lines.push(`- Parent checkout: ${record.parentRepo} (branch: ${record.parentBranch})`);
	}
	if (record.parentSession !== null) {
		lines.push(
			`- Parent session: ${record.parentSession}${record.parentAgentId ? ` (${record.parentAgentId})` : ""}`,
		);
		lines.push(
			`Your final answer to a task from your parent session (${record.parentSession}) is automatically delivered back to your parent — put your full report there (this overrides the general <a2a> rule). If you finish work across multiple turns (e.g. after waiting on subagents or child side agents) or need to send a mid-run update, message your parent with \`pasky__side_agents__tools__send({ target: "parent", message })\`.`,
		);
	}
	lines.push("");
	lines.push("## Finish workflow");
	lines.push(
		'Only after explicit user approval (e.g. "LGTM", "merge it", "ship it") — or explicit parent-agent merge approval — run `.pi/side-agent-finish.sh` via bash:',
	);
	if (record.depth >= 2 && record.parentBranch !== "") {
		lines.push(
			`- Run: \`PI_SIDE_PARENT_REPO="${record.parentRepo}" PI_SIDE_PARENT_BRANCH="${record.parentBranch}" PI_SIDE_AGENT_ID="${record.agentId}" .pi/side-agent-finish.sh\` (modern scripts also read these defaults from \`.pi/active.lock\`).`,
		);
	} else {
		lines.push(
			`- Run: \`.pi/side-agent-finish.sh\` (if an older project script requires env vars, pass \`PI_SIDE_PARENT_REPO="${record.parentRepo}" PI_SIDE_AGENT_ID="${record.agentId}" .pi/side-agent-finish.sh\`).`,
		);
	}
	lines.push(
		"- Exit code 2 (rebase conflict): stay in this worktree, resolve conflicts (`git status` / `git rebase --continue`), then re-run `.pi/side-agent-finish.sh`.",
	);
	if (record.depth >= 2) {
		lines.push(
			"- Exit code 4 (parent checkout moved off its branch): do not force anything; report that your branch is ready for manual integration.",
		);
	}
	lines.push("- After a successful merge/PR, report the landed commit(s) or PR URL cleanly.");
	return lines.join("\n");
}

function sideAgentTools(held: Held): readonly CodeModeTool[] {
	return [
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "start"),
			description:
				"Spawns a new side-agent session in an isolated git worktree branched from committed HEAD (branch `side-agent/<branchHint>`, " +
				"fresh context without parent conversation history or uncommitted changes), runs `.pi/side-agent-start.sh` if present, and sends `description`. " +
				"Answers as soon as kickoff is submitted; the child's final answer, error, or stop is delivered back to you automatically. " +
				"Returns `{ session, agentId, depth, worktreePath, branch, parentBranch, warnings }`.",
			parameters: obj({
				description: described(str({ min: 1 }), "Kickoff task prompt sent verbatim to the new side agent."),
				branchHint: described(
					str({ min: 1, max: 120 }),
					"Short kebab-case slug for the branch name (e.g. 'fix-auth-leak').",
				),
				model: opt(described(ModelChoice, "Optional explicit `{ provider, model, thinking }` ModelChoice.")),
				mode: opt(
					described(
						str({ min: 1, max: 64 }),
						"Optional named mode preset from `pasky.modes` (e.g. 'deep', 'smart'); ignored if `model` is also given.",
					),
				),
			}),
			structuredOutputSchema: StartResult,
			scope: "main",
			execute: async ({ description, branchHint, model, mode }, _api, context) => {
				const resolvedModel = model ?? (mode !== undefined ? resolveModeFromHolding(held, mode) : undefined);
				return answered(
					await chord(
						async (ctx) =>
							(await using(held, ctx)).start(
								{
									description,
									branchHint,
									...(resolvedModel !== undefined ? { model: resolvedModel } : {}),
								},
								ctx,
							),
						context,
					),
				);
			},
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "send"),
			description:
				'Sends a message to a direct child side agent (by `agentId` or `session` ID) or `"parent"` (when you are a child). ' +
				"Steers a running turn by default (`steer: true`); pass `steer: false` to queue as a follow-up. " +
				"When sent by a parent to its child, the child's final answer, error, or stop is delivered back automatically.",
			parameters: obj({
				target: described(str({ min: 1, max: 200 }), 'Direct child `agentId` or `session` ID, or `"parent"`.'),
				message: described(str({ min: 1 }), "Message to send."),
				steer: opt(described(bool(), "true (default): steer the run under way; false: queue as follow-up.")),
			}),
			structuredOutputSchema: SendResult,
			scope: "main",
			execute: async ({ target, message, steer }, _api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await using(held, ctx)).send({ target, message, ...(steer !== undefined ? { steer } : {}) }, ctx),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "status"),
			description:
				'Inspects a direct child side agent (by `agentId` or `session` ID) or `"parent"`: returns live state, branch/worktree, ' +
				"and a bounded tail of the newest transcript entries (default 3) plus any currently running tool or retry. Never poll in a loop.",
			parameters: obj({
				target: described(str({ min: 1, max: 200 }), 'Direct child `agentId` or `session` ID, or `"parent"`.'),
				entries: opt(
					described(int({ min: 1, max: 50 }), "How many newest transcript entries to include (default 3)."),
				),
			}),
			structuredOutputSchema: StatusResult,
			scope: "main",
			replay: "safe",
			execute: async ({ target, entries }, _api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await using(held, ctx)).status({ target, ...(entries !== undefined ? { entries } : {}) }, ctx),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "stop"),
			description:
				"Aborts the running turn of a direct child side agent (by `agentId` or `session` ID). Returns `{ session, agentId, stopped }`.",
			parameters: obj({
				target: described(str({ min: 1, max: 200 }), "Direct child `agentId` or `session` ID."),
			}),
			structuredOutputSchema: StopResult,
			scope: "main",
			execute: async ({ target }, _api, context) =>
				answered(await chord(async (ctx) => (await using(held, ctx)).stop({ target }, ctx), context)),
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "list"),
			description:
				"Lists side-agent sessions in this repository/project with live run state (`idle`, `busy`, `failed`, `stopped`, `archived`): " +
				"`{ self, parent, children, all }`.",
			parameters: obj({}),
			structuredOutputSchema: ListResult,
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered(await chord(async (ctx) => (await using(held, ctx)).list({}, ctx), context)),
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "archive"),
			description:
				"Archives side-agent sessions this session spawned, once you are done with them: they leave the lists and their " +
				"worktree slots return to the reuse pool (branches stay; slots with uncommitted changes or a `git worktree lock` are not reused). " +
				"A person can restore them. Busy sessions and ones you did not spawn are refused. Returns `{ archived, refused: [{ session, reason }] }`.",
			parameters: obj({
				sessions: described(arr(SessionId), "Session IDs of your own children (from `start` or `list`)."),
			}),
			structuredOutputSchema: ArchiveResult,
			scope: "main",
			execute: async ({ sessions }, _api, context) =>
				answered(await chord(async (ctx) => (await using(held, ctx)).archive({ sessions }, ctx), context)),
		}),
	];
}

/** Extract the switch name (`start`, `send`, `status`, `stop`, `list`, `archive`) from a fully qualified tool name. */
function switchOf(toolName: string): string {
	const idx = toolName.lastIndexOf("__");
	return idx < 0 ? toolName : toolName.slice(idx + 2);
}

/** Guard a switched tool so calls check live reference, nearest thing, Use grant, and switch state at call time. */
function guardedTool(
	tool: CodeModeTool,
	held: HeldThing<typeof SideAgentToolsKind>,
	inEffectFn: (thing: ThingId) => boolean,
): HarnessTool {
	const sw = switchOf(tool.name);
	return {
		...tool,
		execute: async (args, api, context) => {
			if (held.ref.state.value.kind === "loading") {
				try {
					await until(held.ref.state, (now) => now.kind !== "loading", context);
				} catch {
					context.abortSignal?.throwIfAborted();
				}
			}
			if (!inEffectFn(held.thing)) throw forbidden(`${tool.name} comes from side-agents tools no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`${tool.name} is no longer given here`);
			if (use.disabled.value.includes(sw as never)) throw forbidden(`${tool.name} is switched off here`);
			return tool.execute(args, api, context);
		},
	};
}

/** `context` without its cancellation: still a harness context, which `chord()` needs (`BACKGROUND_CONTEXT` is none). */
function uncancelled(context: Context): Context {
	return {
		abortSignal: undefined,
		telemetry: context.telemetry,
		value: (key) => context.value(key),
		toString: () => `${context}.uncancelled`,
	};
}

/** Run `fn` with a bounded timeout joined to `parent` context so worker init/turns never stall indefinitely. */
async function withBoundedTimeout<T>(parent: Context, ms: number, fn: (ctx: Context) => Promise<T>): Promise<T> {
	const controller = new AbortController();
	const onParentAbort = () => controller.abort(parent.abortSignal?.reason);
	if (parent.abortSignal?.aborted) controller.abort(parent.abortSignal.reason);
	else parent.abortSignal?.addEventListener("abort", onParentAbort, { once: true });

	const timer = setTimeout(() => controller.abort(new Error(`side-agents: timed out after ${ms}ms`)), ms);
	try {
		return await fn(withAbortSignal(controller.signal, parent));
	} finally {
		clearTimeout(timer);
		parent.abortSignal?.removeEventListener("abort", onParentAbort);
	}
}

export default defineFacet((host) => {
	// Server-only transcript-tail inspection remote for `status`.
	host.serve(
		SideAgentInspect,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				tail: async ({ entries }, ctx) => {
					const opened = await until(harness, (value) => value !== undefined, ctx);
					if (opened === undefined || opened.closing) {
						throw forbidden("side-agents: target worker is closing");
					}
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (known === null || known === undefined || !known.known || known.ended) {
						throw forbidden("side-agents: target session work has ended");
					}
					const convId = conversationId(known.main);
					const conv = await opened.durable.conversation(convId, ctx);
					if (conv === undefined) {
						return { state: "idle" as const, events: [] };
					}
					const limit = Math.min(Math.max(entries ?? DEFAULT_TAIL_ENTRIES, 1), 50);
					return conv.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, conv.id);
						const page = await tx.scanEntries({ conversationId: conv.id, order: "descending" }, limit);
						const items: StatusEvent[] = [...page.items].reverse().map((entry) => summarizeEntry(entry));

						if (live?.tools) {
							for (const slot of live.tools) {
								if (slot.status === "done") continue;
								const tailText = slot.output ? `: ${truncate(slot.output.slice(-MAX_EVENT_CHARS), 300)}` : "";
								items.push({
									kind: "running_tool",
									summary: truncate(`${slot.name} (${slot.status})${tailText}`, MAX_EVENT_CHARS),
								});
							}
						}
						if (live?.nestedTools) {
							for (const slot of live.nestedTools) {
								if (slot.status === "done") continue;
								const tailText = slot.output ? `: ${truncate(slot.output.slice(-MAX_EVENT_CHARS), 240)}` : "";
								items.push({
									kind: "running_tool",
									summary: truncate(`${slot.name} (${slot.status})${tailText}`, MAX_EVENT_CHARS),
								});
							}
						}
						if (live?.generation?.retry) {
							items.push({
								kind: "retry",
								summary: truncate(
									`attempt ${live.generation.attempt}: ${live.generation.retry.error}`,
									MAX_EVENT_CHARS,
								),
							});
						}
						if (live?.compactions && live.compactions.length > 0) {
							const active = live.compactions.map((c) => `${c.trigger} (attempt ${c.attempt})`).join(", ");
							items.push({ kind: "compaction", summary: truncate(active, MAX_EVENT_CHARS) });
						}
						if (live?.run === undefined && live?.runFailure !== undefined) {
							const fail = live.runFailure;
							items.push({
								kind: "run_failure",
								summary: truncate(`${fail.reason}${fail.detail ? `: ${fail.detail}` : ""}`, MAX_EVENT_CHARS),
							});
						}

						const liveState =
							live?.run !== undefined
								? ("busy" as const)
								: live?.runFailure?.reason === "aborted"
									? ("stopped" as const)
									: live?.runFailure !== undefined
										? ("failed" as const)
										: ("idle" as const);

						return {
							state: liveState,
							...(live?.run !== undefined ? { turns: live.run.turns } : {}),
							events: boundEvents(items),
						};
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : SERVER_ONLY),
		},
	);

	contribute(host, sideAgentsPlugin.id("worker"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const held = part.registry(HeldThings);
		const settings = part.registry(SessionSettings);

		/** Immutable birth record for this session once known (`null` for non-side-agent sessions). */
		let cachedRecord: SideAgentRecord | null | undefined;
		let startScriptPending = false;
		let startScriptError: string | undefined;
		let provisionDone: Promise<void> | undefined;

		/** Read this session's `SideAgentRecord` (and trigger manual auto-provisioning once on fresh sessions). */
		const ensureProvisioned = (context: Context): Promise<void> => {
			// Shared by every caller, so it outlives each one's cancellation: a `ready()` cancelled as the parts change during
			// startup would otherwise leave the session without its worktree for good.
			provisionDone ??= withBoundedTimeout(uncancelled(context), AUTO_PROVISION_TIMEOUT_MS, async (bounded) => {
				try {
					const session = runtime.value.session;
					const current = await until(settings, (v) => v !== undefined, bounded);
					if (current === null || current === undefined || !current.known || current.ended) {
						cachedRecord = null;
						return;
					}
					await chord(async (ctx) => {
						const remote = await ctx.get(SideAgentWorker, { session });
						try {
							const existing = await until(remote.record, (v) => v !== undefined, ctx);
							if (existing !== null) {
								cachedRecord = existing;
								return;
							}
							if (current.location === null) {
								cachedRecord = null;
								return;
							}
							const res = await remote.autoProvision(
								{
									machine: current.location.machine as never,
									folder: current.location.folder,
								},
								ctx,
							);
							cachedRecord = res.record;
							startScriptPending = res.startScriptPending;
							startScriptError = res.startScriptError;
						} finally {
							remote.release();
						}
					}, bounded);
				} catch (error) {
					// Fail fast and mark null so we NEVER stall subsequent LLM turns if the server endpoint is unavailable.
					cachedRecord = null;
					reportError("side-agents: worker auto-provision failed", error, BACKGROUND_CONTEXT);
				}
			});
			return awaitWithContext(provisionDone, context);
		};

		// Keep `cachedRecord` warm if a record appears while the worker is live (e.g. restore).
		part.onLive(async (ctx) => {
			try {
				const session = runtime.value.session;
				const remote = await ctx.get(SideAgentWorker, { session });
				const watch = await remote.record.watch(ctx);
				try {
					const apply = (val: SideAgentRecord | null) => {
						if (val !== null) cachedRecord = val;
					};
					watch.start(async (call) => {
						if (call.kind === "value") apply(call.value);
					});
					apply(watch.value);
					await untilAborted(ctx);
				} finally {
					await watch.stop();
					remote.release();
				}
			} catch (error) {
				if (!ctx.abortSignal?.aborted) {
					reportError("side-agents: worker record watch failed", error, BACKGROUND_CONTEXT);
				}
			}
		});

		// Cache-safe `<side_agent>` prompt section + `beforeRequest` hook awaiting slow start scripts.
		const section: PromptSection = {
			key: "side_agent",
			render: () => {
				if (cachedRecord == null) return undefined;
				return formatSideAgentSection(cachedRecord);
			},
		};

		part.contribute(HarnessPlugins, [
			defineExtension({
				name: sideAgentsPlugin.id("context"),
				sections: [section],
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async (_request, _api, context) => {
							if (cachedRecord === undefined) {
								await ensureProvisioned(context);
							}
							if (startScriptPending) {
								const session = runtime.value.session;
								try {
									const res = await chord(async (ctx) => {
										const remote = await ctx.get(SideAgentWorker, { session });
										try {
											return await remote.awaitStartScript({}, ctx);
										} finally {
											remote.release();
										}
									}, context);
									if (!res.ok) startScriptError = res.error;
								} catch (error) {
									if (!context.abortSignal?.aborted) {
										reportError("side-agents: awaiting start script failed", error, BACKGROUND_CONTEXT);
									}
								} finally {
									startScriptPending = false;
								}
							}
							if (startScriptError !== undefined) {
								const msg = startScriptError;
								startScriptError = undefined;
								reportError("side-agents: .pi/side-agent-start.sh failed", new Error(msg), BACKGROUND_CONTEXT);
							}
							return undefined;
						},
						onRunEnd: async (end: RunEnd, api: RunEndApi, context: Context) => {
							try {
								if (cachedRecord === undefined) {
									await ensureProvisioned(context);
								}
								const record = cachedRecord;
								if (record == null || record.parentSession === null) return;

								// Only auto-report the side agent's main conversation (not subagents spawned inside it).
								const current = settings.value;
								if (current == null || !current.known) return;
								if (api.conversationId !== conversationId(current.main)) return;

								// Only auto-report runs that included an input from the parent session (covers queued writes and
								// parent steering into an existing run, while still skipping human-only chats in the child).
								if (end.first === undefined) return;
								const runQuery =
									end.last !== undefined
										? { minEntryId: end.first, maxEntryId: end.last, order: "ascending" as const }
										: { minEntryId: end.first, order: "ascending" as const };
								const runPage = await api.entries(runQuery, 30, undefined, context);
								const hasParentInput = runPage.items.some((entry) => {
									const author = inputAuthor(entry);
									return author?.kind === "agent" && author.session === record.parentSession;
								});
								if (!hasParentInput) return;

								const session = runtime.value.session;
								const payload =
									end.kind === "answered"
										? await (async () => {
												const answerEntry = await api.entry(AssistantEntry, end.answer, context);
												const message = answerEntry?.model?.[0];
												const text =
													message?.role === "assistant"
														? message.content
																.flatMap((block) => (block.type === "text" ? [block.text] : []))
																.join("")
														: "";
												return {
													taskId: String(end.taskId),
													kind: "answered" as const,
													text,
												};
											})()
										: await (async () => {
												let events: StatusEvent[] | undefined;
												if (end.last !== undefined) {
													const page = await api.entries(
														{ minEntryId: end.first, maxEntryId: end.last, order: "descending" },
														DEFAULT_TAIL_ENTRIES,
														undefined,
														context,
													);
													events = [...page.items]
														.reverse()
														.map((entry) => summarizeEntry(entry, MAX_ERROR_EVENT_CHARS));
												}
												return {
													taskId: String(end.taskId),
													kind: "unanswered" as const,
													reason: end.reason,
													...(end.detail !== undefined ? { detail: end.detail } : {}),
													...(events && events.length > 0 ? { events } : {}),
												};
											})();

								// Bounded retry on transient delivery failures; deterministic `taskId` prevents duplicates.
								for (let attempt = 0; attempt < REPORT_RETRY_DELAYS_MS.length; attempt++) {
									const delay = REPORT_RETRY_DELAYS_MS[attempt]!;
									if (delay > 0) {
										if (context.abortSignal?.aborted) return;
										await new Promise((resolve) => setTimeout(resolve, delay));
										if (context.abortSignal?.aborted) return;
									}
									try {
										const res = await chord(async (ctx) => {
											const remote = await ctx.get(SideAgentWorker, { session });
											try {
												return await remote.reportRunEnd(payload, ctx);
											} finally {
												remote.release();
											}
										}, context);
										if (res.delivered || res.permanent) return;
									} catch (error) {
										if (attempt === REPORT_RETRY_DELAYS_MS.length - 1) throw error;
									}
								}
							} catch (error) {
								if (!context.abortSignal?.aborted) {
									reportError("side-agents: onRunEnd auto-report failed", error, BACKGROUND_CONTEXT);
								}
							}
						},
					}),
				],
			}),
		]);

		// Single `thingHarness` registration for `SideAgentToolsKind` combining:
		// 1) switched agent tools (`start`, `send`, `status`, `stop`, `list`, `archive`),
		// 2) `managedPart` for `make`/`config`/`switch`,
		// 3) `ready` hook for manual start-screen auto-provisioning.
		const tools = sideAgentTools(held);
		let nearestNow: ThingId | undefined;
		const isNearest = (thing: ThingId) => thing === nearestNow;

		thingHarness(part, SideAgentToolsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) {
				return { ready: (context) => ensureProvisioned(context) };
			}
			const off = use.disabled.value;
			return {
				tools: tools
					.filter((tool) => !off.includes(switchOf(tool.name) as never))
					.map((tool) => guardedTool(tool, nearest, isNearest)),
				...managedPart(off),
				again: againWhen([use.disabled], (now) =>
					[...SIDE_AGENT_SWITCHES, MANAGE].filter((name) => now.includes(name as never)).join(","),
				),
				ready: (context) => ensureProvisioned(context),
			};
		});

		switchesTools(part, SideAgentToolsKind, {
			description: SIDE_AGENTS_DESCRIPTION,
			instructions: SIDE_AGENTS_INSTRUCTIONS,
			names: SIDE_AGENT_SWITCHES,
			seed: "Side agents",
			scope: "main",
		});
	});
});
