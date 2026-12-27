// Worker facet for pasky.compaction:
// 1. Contributes `HarnessSettings.compaction` dynamically by resolving the nearest
//    `pasky.compaction.policy` thing against the session's offered `SessionModels`.
// 2. Exposes Code Mode tools (`pasky__compaction__policy__get`, `pasky__compaction__policy__set`)
//    so agents can inspect effective per-model overrides or update policy (Admin).

import {
	agentTool,
	arr,
	bool,
	contribute,
	defineFacet,
	int,
	obj,
	opt,
	PluginError,
	type Reference,
	reportError,
	sleep,
	str,
	untilAborted,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	HarnessSettings,
	HeldThings,
	type RunSettings,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CompactionConfig, CompactionKind } from "./contract.ts";
import { type OfferedProvider, type ResolvedCompaction, resolveCompactionSettings } from "./logic.ts";
import { compactionPlugin } from "./plugin.ts";

const RETRY_MS = 30_000;

const AppliedOverrideSchema = obj({
	enabled: opt(bool()),
	reserveTokens: opt(int()),
	keepRecentTokens: opt(int()),
	backgroundTokens: opt(int()),
});

const ResolvedNoteSchema = obj({
	key: str(),
	providerName: str(),
	model: str(),
	contextWindow: int(),
	matchedRule: str(),
	applied: AppliedOverrideSchema,
	skippedReserveReason: opt(str()),
});

const PolicyStatusOutput = obj({
	config: CompactionConfig,
	notes: arr(ResolvedNoteSchema),
});

export default defineFacet((host, self) => {
	let latestResolved: ResolvedCompaction = { settings: undefined, notes: [] };

	// Dynamic `HarnessSettings` contributor: resolves the nearest held Compaction policy
	// thing against `SessionModels` whenever either changes.
	contribute(host, compactionPlugin.id("run-settings"), (objSelf) => {
		const { session } = objSelf.registry(WorkerRuntime).value;
		const holding = objSelf.registry(HeldThings);
		const chosen = objSelf.registry(SessionSettings);
		const models = objSelf.get(SessionModels, { workspace: session, agents: "own" });
		const settings = objSelf.writable<RunSettings>({});
		objSelf.contribute(HarnessSettings, settings);

		objSelf.onLive(async (ctx) => {
			let wanted = false;
			let running = false;
			let stopConfigWatch: (() => Promise<unknown>) | undefined;
			let watchedRef: Reference<typeof CompactionKind.contract> | undefined;

			const syncConfigWatch = async () => {
				const nearest = holding.value?.things.get(CompactionKind.name)?.at(-1)?.ref as
					| Reference<typeof CompactionKind.contract>
					| undefined;
				const read = nearest === undefined ? undefined : withTicks(nearest, "read");
				if (nearest === watchedRef && (read === undefined || stopConfigWatch !== undefined)) return;
				if (stopConfigWatch !== undefined) {
					await stopConfigWatch();
					stopConfigWatch = undefined;
				}
				watchedRef = undefined;
				if (read !== undefined) {
					const watch = await read.config.watch(ctx);
					watch.start(async () => {
						void apply().catch(() => {});
					});
					stopConfigWatch = () => watch.stop();
				}
				watchedRef = nearest;
			};

			const apply = async () => {
				wanted = true;
				if (running) return;
				running = true;
				try {
					while (wanted) {
						wanted = false;
						try {
							await syncConfigWatch();
							const read = watchedRef === undefined ? undefined : withTicks(watchedRef, "read");
							if (read === undefined) {
								latestResolved = { settings: undefined, notes: [] };
								settings.set({});
								continue;
							}
							const rows = (await withTicks(models, "worker")?.list({}, ctx)) ?? [];
							const offered: OfferedProvider[] = rows.map((row) => ({
								provider: row.provider,
								name: row.name,
								providerName: row.providerName,
								models: row.models.map((m) => ({
									model: m.model,
									contextWindow: m.contextWindow,
								})),
							}));
							const resolved = resolveCompactionSettings(read.config.value, offered);
							latestResolved = resolved;
							settings.set(resolved.settings === undefined ? {} : { compaction: resolved.settings });
						} catch (error) {
							if (ctx.abortSignal?.aborted === true) return;
							reportError("pasky.compaction: failed to resolve compaction overrides; retrying", error, ctx);
							await sleep(RETRY_MS, ctx);
							wanted = true;
						}
					}
				} finally {
					running = false;
				}
			};

			const watches = await Promise.all([
				holding.watch(ctx),
				models.providers.watch(ctx),
				models.complete.watch(ctx),
				chosen.watch(ctx),
			]);
			for (const watch of watches) {
				watch.start(async () => {
					void apply().catch(() => {});
				});
			}
			void apply().catch(() => {});
			try {
				await untilAborted(ctx);
			} finally {
				if (stopConfigWatch !== undefined) await stopConfigWatch();
				await Promise.all(watches.map((watch) => watch.stop()));
			}
		});
	});

	// Code Mode tools on the Compaction policy kind.
	thingHarness(self, CompactionKind, (things) => {
		const nearest = things.at(-1);
		const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
		if (nearest === undefined || read === undefined) return {};

		const getTool = defineTool({
			name: agentTool(CompactionKind.name, "get"),
			description:
				"Reads the active compaction policy and shows which per-model overrides currently apply (or were safely skipped for smaller context windows) in this session.",
			parameters: obj({}),
			structuredOutputSchema: PolicyStatusOutput,
			execute: async () => {
				const payload = {
					config: read.config.value,
					notes: [...latestResolved.notes],
				};
				return {
					output: [{ type: "text", text: JSON.stringify(payload) }],
					structuredOutput: payload,
				};
			},
		});

		const setTool = defineTool({
			name: agentTool(CompactionKind.name, "set"),
			description:
				"Replaces the active compaction policy configuration (defaults and model override rules). Requires Edit (Admin) on the active Compaction policy thing.",
			parameters: obj({ config: CompactionConfig }),
			structuredOutputSchema: obj({ config: CompactionConfig }),
			execute: async ({ config }, _api, ctx) => {
				const edit = withTicks(nearest.ref, "edit");
				if (edit === undefined) {
					throw new PluginError(
						compactionPlugin.id("forbidden"),
						"You do not have Edit permission on the active Compaction policy thing.",
					);
				}
				const saved = await edit.set({ config }, ctx);
				const payload = { config: saved };
				return {
					output: [{ type: "text", text: JSON.stringify(payload) }],
					structuredOutput: payload,
				};
			},
		});

		return {
			description:
				"Compaction policy: per-model reserveTokens, keepRecentTokens, and backgroundTokens overrides with context-window safety guards.",
			tools: [getTool, setTool],
		};
	});
});
