// Worker facet for pasky.session-summary:
// - Observes held `ModelProvider` things (with Use) and the session's workspace via `thingHarness`.
// - Hooks `GenerationTask.onRunEnd` via `HarnessPlugins` to update the session's one-line LLM summary after main
//   conversation turns (debounced, non-blocking, with incremental vs full re-summarize logic).
// - Keeps the worker alive while a summary LLM request is in flight (`WorkerBusy`).
// - Serves `SessionSummaryControl` on the session worker so people can force-update or reset the summary on demand.

import {
	type Api,
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type KindName,
	type Model,
	type NativeWatchable,
	PluginError,
	type Provider,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	admitBySessionAccess,
	anthropicMessagesApi,
	type ConversationId,
	clampThinkingLevel,
	type EntryRecord,
	type Extension,
	GenerationTask,
	googleGenerativeAIApi,
	hook,
	mergeHeaders,
	mistralConversationsApi,
	normalizeContext,
	openAICompletionsApi,
	openAIResponsesApi,
	type ProviderHeaders,
	type ProviderStreams,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type InterfaceHeld,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import {
	DEFAULT_SUMMARY_SETTINGS,
	EMPTY_SUMMARY_STATUS,
	SessionSummaryConfig,
	SessionSummaryControl,
	SessionSummaryState,
	type SummarySettings,
	type SummaryStatus,
} from "./contract.ts";
import { sessionSummaryPlugin } from "./plugin.ts";
import {
	AUTO_DETECT_MODELS,
	type AvailableProvider,
	buildConversationFromEntries,
	buildSummaryPrompt,
	candidateKey,
	extractErrorCode,
	LLM_TIMEOUT_MS,
	nameFromFirstMessage,
	SUMMARY_SYSTEM_PROMPT,
	sanitizeSummary,
	selectSummaryCandidates,
} from "./summarize.ts";

type HeldModelProvider = InterfaceHeld<typeof ModelProvider>;

/** Internal controller shared between the host-lifetime worker service and `SessionSummaryControl`. */
type SummaryController = {
	readonly pending: NativeWatchable<boolean>;
	readonly resolvedModel: NativeWatchable<string>;
	readonly lastError: NativeWatchable<string>;
	update(force: boolean, ctx: Context): Promise<SummaryStatus>;
	reset(ctx: Context): Promise<SummaryStatus>;
};

const SummaryService = sessionSummaryPlugin.registry<SummaryController, SummaryController | undefined>("service", {
	version: 1,
});

const NEEDS_MODEL_CODE = "pi.providers.needs-model";
const MAX_FALLBACK_ATTEMPTS = 4;

export default defineFacet((host) => {
	host.serve(SummaryService, { compose: (table) => table[0]?.value });

	contribute(host, sessionSummaryPlugin.id("worker"), (own) => {
		const runtime = own.registry(WorkerRuntime);
		const harnesses = own.registry(SessionHarness);
		const sessionSettings = own.registry(SessionSettings);
		const providerCode = own.registry(ModelProviderCode);
		const session = runtime.value.session;

		const configRef = own.get(SessionSummaryConfig, {});
		const stateRef = own.get(SessionSummaryState, { session });
		const modelsRef = own.get(SessionModels, { workspace: session, agents: "own" });

		const busy = own.writable(0);
		const pending = own.writable(false);
		const resolvedModel = own.writable("");
		const lastError = own.writable("");

		own.contribute(WorkerBusy, busy);

		/** Held model providers with Use, updated by `thingHarness`. */
		let usableProviders: readonly HeldModelProvider[] = [];
		/** Current session workspace name reader, updated by `thingHarness`. */
		let readWorkspaceName: () => string = () => "";
		/** Provider/model keys that returned provider errors or `needs-model` during this worker's life. */
		const rejectedModels = new Set<string>();
		/** Loaded pi-ai providers by kind name (cached for this worker's life). */
		const loadedProviders = new Map<KindName, Promise<Provider>>();
		/** Lazy stream adapters for compatible/fallback APIs. */
		const fallbackStreams = new Map<Api, ProviderStreams>();
		/** Single in-flight summary update promise to avoid concurrent duplicate LLM calls. */
		let inFlight: Promise<SummaryStatus> | undefined;

		const currentSettings = (): SummarySettings =>
			configRef.state.value.kind === "live" ? configRef.settings.value : DEFAULT_SUMMARY_SETTINGS;

		const currentStatus = (): SummaryStatus =>
			stateRef.state.value.kind === "live" ? stateRef.status.value : EMPTY_SUMMARY_STATUS;

		const resolveProviderCode = async (kind: KindName): Promise<Provider | undefined> => {
			const entry = providerCode.value.get(kind)?.value;
			if (entry === undefined) return undefined;
			let promise = loadedProviders.get(kind);
			if (promise === undefined) {
				promise = entry.load().catch((err: unknown) => {
					loadedProviders.delete(kind);
					throw err;
				});
				loadedProviders.set(kind, promise);
			}
			return promise;
		};

		const streamForApi = (piProvider: Provider, api: Api): ProviderStreams => {
			const supported = new Set<Api>([...(piProvider.chatApis ?? []), ...piProvider.getModels().map((m) => m.api)]);
			if (supported.has(api)) return piProvider;
			let cached = fallbackStreams.get(api);
			if (cached === undefined) {
				cached = lazyStreamsForApi(api);
				if (cached !== undefined) fallbackStreams.set(api, cached);
			}
			return cached ?? piProvider;
		};

		const buildAvailableProviders = async (ctx: Context): Promise<AvailableProvider[]> => {
			const byId = new Map<ProviderId, HeldModelProvider>();
			for (const held of usableProviders) {
				if (providerCode.value.has(held.kind)) byId.set(held.thing, held);
			}
			if (byId.size === 0) return [];

			// The models come from SessionModels' method: a held provider's own `models` has a value only while followed.
			const workerModels = modelsRef.state.value.kind === "live" ? withTicks(modelsRef, "worker") : undefined;
			if (workerModels === undefined) return [];
			const rows = await workerModels.list({}, ctx);
			const rowsById = new Map(
				rows.map((r) => [r.provider, { name: r.name, models: r.models.map((m) => m.model) }]),
			);

			const out: AvailableProvider[] = [];
			for (const [providerId, held] of byId) {
				const info = held.ref.info.value;
				const listed = rowsById.get(providerId);
				if (listed === undefined) continue;
				out.push({
					providerId,
					providerType: info.providerType,
					name: listed.name,
					providerName: info.providerName,
					signedIn: info.status === "signedIn",
					models: listed.models,
				});
			}
			return out;
		};

		/** The latest preview refresh: an older one that answers late sets nothing. */
		let previewRun = 0;
		const refreshResolvedModelPreview = (): void => {
			const run = ++previewRun;
			void (async () => {
				const available = await buildAvailableProviders(BACKGROUND_CONTEXT);
				if (run !== previewRun || runtime.value.ending) return;
				const first = selectSummaryCandidates(available, currentSettings(), rejectedModels)[0];
				resolvedModel.set(first?.displayName ?? "");
			})().catch((err: unknown) => {
				if (runtime.value.ending) return;
				reportError("session-summary: model preview failed", err, BACKGROUND_CONTEXT);
			});
		};

		thingHarness(own, ModelProvider, (things, objects) => {
			usableProviders = things.filter((held) => held.granted.has("use"));
			readWorkspaceName = () => objects.here.info.value.name;
			refreshResolvedModelPreview();
			return {};
		});

		own.on(configRef.settings, () => refreshResolvedModelPreview());
		own.on(modelsRef.state, () => refreshResolvedModelPreview());

		const readMainEntries = async (
			ctx: Context,
		): Promise<{
			readonly entries: readonly EntryRecord[];
			readonly firstMessageEntries: readonly EntryRecord[];
		}> => {
			const harness = await until(harnesses, (open) => open !== undefined && !open.closing, ctx);
			if (harness === undefined || harness.closing) return { entries: [], firstMessageEntries: [] };
			await harness.ready(ctx);
			const known = await until(sessionSettings, (now) => now?.known === true, ctx);
			if (!known?.known || known.ended) return { entries: [], firstMessageEntries: [] };
			const conv = await harness.durable.conversation(conversationId(known.main), ctx);
			if (conv === undefined) return { entries: [], firstMessageEntries: [] };
			const contextView = await conv.context(ctx);
			const headPage = await conv.entries({ order: "ascending" }, 20, undefined, ctx);
			return { entries: contextView.entries, firstMessageEntries: headPage.items };
		};

		const persistError = async (prev: SummaryStatus, errText: string, ctx: Context): Promise<SummaryStatus> => {
			lastError.set(errText);
			const next: SummaryStatus = { ...prev, lastError: errText };
			const writer = stateRef.state.value.kind === "live" ? withTicks(stateRef, "worker") : undefined;
			if (writer !== undefined) {
				try {
					const saved = await writer.save({ status: next }, ctx);
					return saved.status;
				} catch {
					// Keep local error if server state save failed.
				}
			}
			return next;
		};

		const runSummary = async (force: boolean, ctx: Context): Promise<SummaryStatus> => {
			if (runtime.value.ending) return currentStatus();
			if (force) {
				rejectedModels.clear();
				lastError.set("");
			}

			// Ensure server state and config are live before reading/writing them.
			await until(stateRef.state, (s) => s.kind === "live", ctx);
			await until(configRef.state, (s) => s.kind === "live", ctx);
			await until(modelsRef.state, (s) => s.kind === "live", ctx);

			const config = configRef.settings.value;
			const prev = stateRef.status.value;

			// Read conversation entries (also waits for harness readiness & held providers).
			const { entries } = await readMainEntries(ctx);
			const extracted = buildConversationFromEntries(entries);
			if (extracted.conversation.trim() === "") {
				return prev;
			}

			const available = await buildAvailableProviders(ctx);
			const candidates = selectSummaryCandidates(available, config, rejectedModels);
			if (candidates.length === 0) {
				const errText =
					config.provider.trim() !== "" || config.model.trim() !== ""
						? `Configured model not available (${[config.provider, config.model].filter(Boolean).join("/")})`
						: `No summary model available (tried: ${AUTO_DETECT_MODELS.join(", ")})`;
				return persistError(prev, errText, ctx);
			}

			const tokensSinceLastSummary = extracted.tokens - prev.lastSummaryConvTokens;
			const shouldResummarize = prev.summary === "" || tokensSinceLastSummary >= config.resummarizeTokenThreshold;
			const prompt = buildSummaryPrompt({
				conversation: extracted.conversation,
				lastSummary: prev.summary,
				shouldResummarize,
			});

			let status = prev;
			let lastFailure = "";
			const limit = Math.min(candidates.length, MAX_FALLBACK_ATTEMPTS);

			for (let i = 0; i < limit; i++) {
				const candidate = candidates[i]!;
				const held = usableProviders.find((h) => h.thing === candidate.providerId);
				const authorize = held?.ref.authorize;
				if (held === undefined || authorize === undefined) continue;

				resolvedModel.set(candidate.displayName);

				const workerModels = withTicks(modelsRef, "worker");
				if (workerModels === undefined) {
					lastFailure = "SessionModels worker access unavailable";
					break;
				}
				let def: Model<Api>;
				try {
					def = (await workerModels.definition(
						{ provider: candidate.providerId, model: candidate.modelId },
						ctx,
					)) as Model<Api>;
				} catch (err) {
					lastFailure = extractErrorCode(err instanceof Error ? err.message : String(err));
					if (!candidate.explicit) rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
					continue;
				}

				const deadline = AbortSignal.timeout(LLM_TIMEOUT_MS);
				const combinedSignal =
					ctx.abortSignal === undefined ? deadline : AbortSignal.any([ctx.abortSignal, deadline]);
				const callCtx = withAbortSignal(combinedSignal, BACKGROUND_CONTEXT);

				let auth: Awaited<ReturnType<typeof authorize>>;
				try {
					auth = await authorize({}, callCtx);
				} catch (err) {
					if (err instanceof PluginError && err.code === NEEDS_MODEL_CODE) {
						lastFailure = "Provider uses custom config (needs bound auth)";
						if (!candidate.explicit) {
							rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
							continue;
						}
						break;
					}
					lastFailure = extractErrorCode(err instanceof Error ? err.message : String(err));
					if (!candidate.explicit) {
						rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
						continue;
					}
					break;
				}

				const piProvider = await resolveProviderCode(held.kind);
				if (piProvider === undefined) {
					lastFailure = `Missing provider code for ${held.kind}`;
					if (!candidate.explicit) rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
					continue;
				}

				const sentModel: Model<Api> = {
					...def,
					provider: piProvider.id,
					baseUrl: auth.auth.baseUrl ?? def.baseUrl,
				};
				const mergedHeaders = sanitizeHeaders(mergeHeaders(def.headers, auth.auth.headers));
				const level = clampThinkingLevel(sentModel, "minimal");
				const streamTarget = streamForApi(piProvider, sentModel.api);

				let response: Awaited<ReturnType<ReturnType<typeof streamTarget.streamSimple>["result"]>>;
				try {
					const transcript = normalizeContext({
						systemPrompt: SUMMARY_SYSTEM_PROMPT,
						messages: [
							{
								role: "user",
								content: [{ type: "text", text: prompt }],
								timestamp: Date.now(),
							},
						],
					});
					const stream = streamTarget.streamSimple(sentModel, transcript, {
						apiKey: auth.auth.apiKey,
						...(mergedHeaders === undefined ? {} : { headers: mergedHeaders }),
						...(auth.env === undefined ? {} : { env: auth.env }),
						maxTokens: config.maxTokens,
						cacheRetention: "none",
						...(level === "off" ? {} : { reasoning: level }),
						signal: combinedSignal,
					});
					response = await stream.result();
				} catch (err) {
					lastFailure = extractErrorCode(err instanceof Error ? err.message : String(err));
					if (!candidate.explicit) {
						rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
						continue;
					}
					break;
				}

				// Accumulate usage & cost even if the response later has an error or empty text.
				status = addUsage(status, response.usage, candidate.displayName);

				if (response.stopReason === "error") {
					lastFailure = extractErrorCode(response.errorMessage ?? "provider error");
					if (!candidate.explicit) {
						rejectedModels.add(candidateKey(candidate.providerId, candidate.modelId));
						continue;
					}
					break;
				}

				const rawText = response.content
					.filter((block): block is { type: "text"; text: string } => block.type === "text")
					.map((block) => block.text)
					.join(" ");
				const summary = sanitizeSummary(rawText);
				if (summary === "") {
					lastFailure = "Empty summary response";
					continue;
				}

				lastError.set("");
				const now = Date.now();
				const nextStatus: SummaryStatus = {
					...status,
					summary,
					lastSetName: summary,
					model: candidate.displayName,
					turnsSinceSummary: 0,
					lastSummaryAt: now,
					lastSummaryConvTokens: extracted.tokens,
					pausedByManualRename: false,
					lastError: "",
				};
				const rename =
					force || !config.respectManualRename || prev.lastSetName === ""
						? { name: summary }
						: { name: summary, onlyIfMatches: prev.lastSetName };
				const writer = withTicks(stateRef, "worker");
				if (writer === undefined) return nextStatus;
				const saved = await writer.save({ status: nextStatus, rename }, ctx);
				return saved.status;
			}

			return persistError(status, lastFailure || "Failed to generate summary", ctx);
		};

		const executeUpdate = (force: boolean, ctx: Context): Promise<SummaryStatus> => {
			if (inFlight !== undefined) return inFlight;
			pending.set(true);
			busy.set(1);
			const task = runSummary(force, ctx).finally(() => {
				inFlight = undefined;
				pending.set(false);
				busy.set(0);
			});
			inFlight = task;
			return task;
		};

		const executeReset = async (ctx: Context): Promise<SummaryStatus> => {
			if (inFlight !== undefined) {
				await inFlight.catch(() => {});
			}
			rejectedModels.clear();
			lastError.set("");
			await until(stateRef.state, (s) => s.kind === "live", ctx);
			const { firstMessageEntries } = await readMainEntries(ctx);
			const extracted = buildConversationFromEntries(firstMessageEntries);
			const fallbackName = nameFromFirstMessage(extracted.firstUserMessage);
			const writer = withTicks(stateRef, "worker");
			if (writer === undefined) return EMPTY_SUMMARY_STATUS;
			return writer.clear(fallbackName === "" ? {} : { restoreName: fallbackName }, ctx);
		};

		const handleRunEnd = async (runConversationId: ConversationId): Promise<void> => {
			if (runtime.value.ending) return;
			const settings = sessionSettings.value;
			if (!settings?.known || settings.ended) return;
			// Only summarize the session's main conversation (never subagents).
			if (runConversationId !== conversationId(settings.main)) return;

			const config = currentSettings();
			if (!config.enabled) return;

			const prev = currentStatus();
			const writer = stateRef.state.value.kind === "live" ? withTicks(stateRef, "worker") : undefined;

			// Respect deliberate manual renames after our plugin has already named the session once.
			if (config.respectManualRename && prev.lastSetName !== "") {
				const currentName = readWorkspaceName();
				if (currentName !== "" && currentName !== prev.lastSetName) {
					if (!prev.pausedByManualRename && writer !== undefined) {
						await writer
							.save({ status: { ...prev, pausedByManualRename: true } }, BACKGROUND_CONTEXT)
							.catch(() => {});
					}
					return;
				}
			}

			const turnsSinceSummary = prev.turnsSinceSummary + 1;
			const elapsed = Date.now() - prev.lastSummaryAt;

			// Debounce: record turn count and skip LLM call until enough time has elapsed.
			if (prev.summary !== "" && elapsed < config.debounceSeconds * 1000) {
				if (writer !== undefined) {
					await writer.save({ status: { ...prev, turnsSinceSummary } }, BACKGROUND_CONTEXT).catch(() => {});
				}
				return;
			}

			// Fire non-blocking update (errors are persisted into status.lastError).
			if (inFlight !== undefined) return;
			try {
				await executeUpdate(false, BACKGROUND_CONTEXT);
			} catch (err) {
				reportError("session-summary: background summary update failed", err, BACKGROUND_CONTEXT);
			}
		};

		const extension: Extension = {
			name: sessionSummaryPlugin.name,
			hooks: [
				hook(GenerationTask, {
					onRunEnd: (end, api) => {
						if (end.kind !== "answered") return;
						void handleRunEnd(api.conversationId);
					},
				}),
			],
		};

		own.contribute(HarnessPlugins, [extension]);
		own.contribute(SummaryService, {
			pending,
			resolvedModel,
			lastError,
			update: executeUpdate,
			reset: executeReset,
		});
	});

	host.serve(
		SessionSummaryControl,
		(_params, _principal, _admitted, ctrlSelf) => {
			const service = ctrlSelf.registry(SummaryService);
			const getService = async (ctx: Context): Promise<SummaryController> => {
				const found = await until(service, (s) => s !== undefined, ctx);
				return found!;
			};
			const followScalar = <T extends boolean | string>(pick: (svc: SummaryController) => NativeWatchable<T>) =>
				ctrlSelf.follow(service, async (svc: SummaryController, observer, ctx) => {
					const watch = await pick(svc).watch(ctx);
					watch.start(async (call, context) => {
						if (call.kind === "value") {
							observer.advance({ kind: "value", value: call.value, ops: [], retired: false }, context);
						} else {
							observer.advance(call, context);
						}
					});
					return { value: watch.value, detach: () => void watch.stop() };
				});
			return {
				pending: followScalar((svc) => svc.pending),
				resolvedModel: followScalar((svc) => svc.resolvedModel),
				lastError: followScalar((svc) => svc.lastError),
				update: async ({ force }, ctx) => (await getService(ctx)).update(force ?? true, ctx),
				reset: async (_args, ctx) => (await getService(ctx)).reset(ctx),
			};
		},
		{ admit: admitBySessionAccess(SessionSummaryControl) },
	);
});

function sanitizeHeaders(headers: ProviderHeaders | undefined): Record<string, string> | undefined {
	if (headers === undefined) return undefined;
	const out: Record<string, string> = {};
	let count = 0;
	for (const [key, value] of Object.entries(headers)) {
		if (typeof value === "string") {
			out[key] = value;
			count++;
		}
	}
	return count > 0 ? out : undefined;
}

function addUsage(
	prev: SummaryStatus,
	usage:
		| {
				readonly input: number;
				readonly output: number;
				readonly cost?: {
					readonly input: number;
					readonly output: number;
					readonly cacheRead: number;
					readonly cacheWrite: number;
					readonly total: number;
				};
		  }
		| undefined,
	modelDisplay: string,
): SummaryStatus {
	return {
		...prev,
		model: modelDisplay,
		llmCalls: prev.llmCalls + 1,
		inputTokens: prev.inputTokens + (usage?.input ?? 0),
		outputTokens: prev.outputTokens + (usage?.output ?? 0),
		costInput: prev.costInput + (usage?.cost?.input ?? 0),
		costOutput: prev.costOutput + (usage?.cost?.output ?? 0),
		costCacheRead: prev.costCacheRead + (usage?.cost?.cacheRead ?? 0),
		costCacheWrite: prev.costCacheWrite + (usage?.cost?.cacheWrite ?? 0),
		costTotal: prev.costTotal + (usage?.cost?.total ?? 0),
	};
}

function lazyStreamsForApi(api: Api): ProviderStreams | undefined {
	switch (api) {
		case "openai-completions":
			return openAICompletionsApi();
		case "openai-responses":
			return openAIResponsesApi();
		case "anthropic-messages":
			return anthropicMessagesApi();
		case "google-generative-ai":
			return googleGenerativeAIApi();
		case "mistral-conversations":
			return mistralConversationsApi();
		default:
			return undefined;
	}
}
