// Worker facet for pasky.side-agents:
// - Registers ONE `thingHarness` for `SideAgentToolsKind` (`pasky__side_agents__tools`: `start`, `list`, `wait_any`, `archive`)
//   alongside `switchesTools` (`make`, `config`, `switch`), reusing `pi.agent-to-agent` for `send`, `answer`, and `stop`.
// - Resolves optional `mode` parameter on `start` directly from the nearest held `pasky.modes.modes` configuration thing
//   (soft integration: no hard plugin dependency required).
// - Contributes a prompt-cache-safe `<side_agent>` prompt section containing ONLY immutable birth facts for side-agent
//   sessions (branch, worktree, parentRepo/parentBranch, finish workflow, and parent session ID for `a2a` reporting).
// - Auto-provisions worktrees inside `ready()` for brand-new sessions started from "What do you want to do?" with the
//   Side agent toggle ON (fail-fast bounded, never retried on error), and awaits slow `.pi/side-agent-start.sh` scripts
//   in `beforeRequest` (avoiding READY_MS cap).

import {
	agentTool,
	arr,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	described,
	forbidden,
	idOf,
	int,
	type NativeWatchable,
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
import { MANAGE, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	defineExtension,
	GenerationTask,
	hook,
	type PromptSection,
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
	SessionSettings,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	ArchiveResult,
	ListResult,
	SIDE_AGENT_SWITCHES,
	type SideAgentRecord,
	type SideAgentToolsId,
	SideAgentToolsKind,
	SideAgentWorker,
	StartResult,
	WaitAnyResult,
	WaitTargetState,
} from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";

const SIDE_AGENTS_DESCRIPTION =
	"Side agents: spawn isolated git-worktree child sessions in the same project, inspect parent/child tree, wait on children, and archive finished ones.";

const SIDE_AGENTS_INSTRUCTIONS =
	"Use `start` to launch a child session in its own git worktree and branch (`side-agent/<branchHint>`), `list` to inspect " +
	"your parent/children tree (with session IDs), and `wait_any` to wait for children to become idle/failed/stopped, " +
	"and `archive` to put away children you spawned once you are done with them. " +
	"For messaging, reading answers, and stopping children, use `pi__agent_to_agent__messages` (`send`, `answer`, `stop`).";

const MODES_KIND_NAME = "pasky.modes.modes";
const AUTO_PROVISION_TIMEOUT_MS = 7_500;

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
			`When your task is complete, or if you are blocked and need guidance, report back to your parent session (${record.parentSession}) via \`pi__agent_to_agent__messages__send\`.`,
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
				"Spawns a new side-agent session in an isolated git worktree under the same project, branched from this session's current HEAD " +
				"(branch `side-agent/<branchHint>`), runs `.pi/side-agent-start.sh` if present, and sends `description` as its kickoff task. " +
				"Returns `{ session, agentId, depth, worktreePath, branch, parentBranch, warnings }`. " +
				"Use `pi__agent_to_agent__messages` (`send`, `answer`, `stop`) with the returned `session` ID to interact with it.",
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
			name: agentTool(SideAgentToolsKind.name, "list"),
			description:
				"Lists side-agent sessions in this repository/project with live run state (`idle`, `busy`, `failed`, `stopped`, `archived`): " +
				"`{ self, parent, children, all }`. Use each entry's `session` ID with `pi__agent_to_agent__messages`.",
			parameters: obj({}),
			structuredOutputSchema: ListResult,
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered(await chord(async (ctx) => (await using(held, ctx)).list({}, ctx), context)),
		}),
		defineTool({
			name: agentTool(SideAgentToolsKind.name, "wait_any"),
			description:
				'Waits reactively until any of `sessions` enters one of `states` (default: `["idle", "failed", "stopped", "archived"]`) ' +
				"or `timeoutMs` elapses (default: 120000 ms). Returns `{ timedOut, matched, states }`.",
			parameters: obj({
				sessions: described(arr(SessionId), "One or more side-agent session IDs to wait on."),
				states: opt(described(arr(WaitTargetState), "States that satisfy the wait.")),
				timeoutMs: opt(described(int({ min: 1_000, max: 600_000 }), "Timeout in milliseconds (default 120000).")),
			}),
			structuredOutputSchema: WaitAnyResult,
			scope: "main",
			replay: "safe",
			execute: async ({ sessions, states, timeoutMs }, _api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await using(held, ctx)).waitAny(
								{
									sessions,
									...(states !== undefined ? { states } : {}),
									...(timeoutMs !== undefined ? { timeoutMs } : {}),
								},
								ctx,
							),
						context,
					),
				),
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

/** Extract the switch name (`start`, `list`, `wait_any`, `archive`) from a fully qualified tool name. */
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
	contribute(host, sideAgentsPlugin.id("worker"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		const held = part.registry(HeldThings);
		const settings = part.registry(SessionSettings) as NativeWatchable<
			| {
					readonly known: true;
					readonly ended: boolean;
					readonly location: { readonly machine: string; readonly folder: string } | null;
			  }
			| { readonly known: false; readonly ended: true }
			| undefined
			| null
		>;

		/** Immutable birth record for this session once known (`null` for non-side-agent sessions). */
		let cachedRecord: SideAgentRecord | null | undefined;
		let startScriptPending = false;
		let startScriptError: string | undefined;
		let provisionDone: Promise<void> | undefined;

		/** Read this session's `SideAgentRecord` (and trigger manual auto-provisioning once on fresh sessions). */
		const ensureProvisioned = (context: Context): Promise<void> => {
			if (provisionDone !== undefined) return provisionDone;
			provisionDone = withBoundedTimeout(context, AUTO_PROVISION_TIMEOUT_MS, async (bounded) => {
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
					if (!context.abortSignal?.aborted) {
						reportError("side-agents: worker auto-provision failed", error, BACKGROUND_CONTEXT);
					}
				}
			});
			return provisionDone;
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
					}),
				],
			}),
		]);

		// Single `thingHarness` registration for `SideAgentToolsKind` combining:
		// 1) switched agent tools (`start`, `list`, `wait_any`, `archive`),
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
