// A worker watches committed spend even while nobody is looking: the provider keeps warming then too.
import {
	type Api,
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type Model,
	type Reference,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	AgentDoc,
	type AgentState,
	admitBySessionAccess,
	type CommitChange,
	type CommitObservation,
	CompactionTask,
	type ConversationId,
	GenerationTask,
	type Harness,
	hook,
	LiveDoc,
	type LiveState,
	UsageDoc,
	type UsageState,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type InterfaceHeld,
	type OpenHarness,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CacheNoticeEntry, CacheStatus, type Notice, type Status } from "./contract.ts";
import type { CacheModel } from "./logic.ts";
import { cachePlugin } from "./plugin.ts";
import { type Changes, Tracker } from "./tracker.ts";

type Provider = InterfaceHeld<typeof ModelProvider>;

/** Group changes before acting on them. A single commit may also touch other conversations. */
export function groupChanges(changes: readonly CommitChange[]) {
	const groups = new Map<ConversationId, Changes>();
	function group(id: ConversationId) {
		let found = groups.get(id);
		if (!found) {
			found = {};
			groups.set(id, found);
		}
		return found;
	}
	for (const change of changes) {
		if (change.type === "document" && change.kind === "change" && change.conversationId !== undefined) {
			const id = change.conversationId;
			switch (change.record.kind) {
				case UsageDoc.definition.kind:
					group(id).ledger = (change.value as UsageState).models;
					group(id).usageOnly = changes.length === 1;
					break;
				case LiveDoc.definition.kind:
					group(id).live = change.value as LiveState;
					break;
				case AgentDoc.definition.kind:
					group(id).agent = change.value as AgentState;
					break;
			}
		} else if (change.type === "entry") {
			const facts = group(change.value.conversationId);
			facts.entries ??= [];
			facts.entries.push(change.value);
		} else if (change.type === "task" && change.value.kind === CompactionTask.definition.name) {
			group(change.value.conversationId).compaction = {
				id: change.value.id,
				terminal: change.value.state.status === "terminal",
			};
		}
	}
	for (const changes of groups.values()) changes.entries?.sort((a, b) => a.id - b.id);
	return groups;
}

function settings(provider: string, model: Model<Api>, held: readonly Provider[]): CacheModel {
	const ref = held.find((item) => item.thing === provider)?.ref;
	const active = ref?.state.value.kind === "live" ? ref : undefined;
	return {
		providerType: active?.info.value.providerType ?? provider,
		retention: active?.promptCache.value.retention ?? "short",
		warm: active?.promptCache.value.warm === true,
		promptCache: model.promptCache,
		readPerMillion: model.cost.cacheRead,
	};
}

/** On resume, usage entries don't carry the definition. Ask only for the latest model, never for a whole catalog. */
async function restore(
	track: Tracker,
	open: OpenHarness,
	id: ConversationId,
	models: Reference<typeof SessionModels>,
	providers: () => readonly Provider[],
	ctx: Context,
) {
	const conversation = await open.durable.conversation(id, ctx);
	if (!conversation) return;
	const [live, agent, ledger] = await Promise.all([
		open.durable.snapshot(LiveDoc, id, ctx),
		open.durable.snapshot(AgentDoc, id, ctx),
		open.durable.snapshot(UsageDoc, id, ctx),
	]);
	track.seed(live, agent, ledger?.models);
	if (!track.needsHistory) return;
	const page = await conversation.entries({ order: "descending" }, 50, undefined, ctx);
	// Populate the comparison baseline immediately so a prompt sent while catalogs load never misses its baseline.
	track.resume([...page.items].reverse(), undefined);
	const lastEntry = page.items.find((entry) => entry.kind === "pi.assistant" || entry.head !== undefined);
	const last = lastEntry?.model?.[0];
	const reader = withTicks(models, "worker");
	if (reader && lastEntry && last?.role === "assistant" && agent?.model?.modelId === last.model) {
		// A provider whose catalog never arrives must not block live notices.
		const timeout = AbortSignal.timeout(5000);
		const bound = withAbortSignal(ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout, ctx);
		try {
			await until(reader.complete, (complete) => complete, bound);
			await open.ready(bound);
			const provider = agent.model.provider as ProviderId;
			const definition = (await reader.definition({ provider, model: last.model as ModelId }, bound)) as Model<Api>;
			const cache = settings(provider, definition, providers());
			if (last.provider === provider || last.provider === cache.providerType) {
				track.applyRecoveredModel(lastEntry.id, { provider, model: last.model, settings: cache }, ctx);
			}
		} catch {
			// An old model may no longer be offered to these agents. Still keep the comparison baseline.
			ctx.abortSignal?.throwIfAborted();
		}
	}
}

/** Append a passive non-model transcript entry outside Durable's synchronous commit-adoption callback. */
async function appendInlineNotice(open: OpenHarness, id: ConversationId, notice: Notice): Promise<void> {
	try {
		await Promise.resolve();
		const conversation = await open.durable.conversation(id, BACKGROUND_CONTEXT);
		if (!conversation) return;
		await conversation.submit(
			{ type: "write", entry: { kind: CacheNoticeEntry.kind, data: notice } },
			BACKGROUND_CONTEXT,
		);
	} catch {
		// Ignore writes rejected while a harness is read-only or closing.
	}
}

export default defineFacet((host) => {
	const sessions = new WeakMap<Harness, Map<ConversationId, Tracker>>();
	function tracker(harness: Harness, id: ConversationId) {
		let conversations = sessions.get(harness);
		if (!conversations) {
			conversations = new Map();
			sessions.set(harness, conversations);
		}
		let track = conversations.get(id);
		if (!track) {
			track = new Tracker();
			conversations.set(id, track);
		}
		return track;
	}
	let providers: readonly Provider[] = [];
	contribute(host, cachePlugin.id("monitor"), (own) => {
		const harness = own.registry(SessionHarness);
		let observation: CommitObservation | undefined;
		own.open(
			async () => null,
			() => observation?.detach(),
		);
		own.on(harness, ({ value: open }) => {
			observation?.detach();
			if (!open) return;
			observation = open.durable.observeCommits({
				advance: ({ changes }, ctx) => {
					for (const [id, facts] of groupChanges(changes)) {
						const emitted = tracker(open.durable, id).commit(facts, Date.now(), ctx);
						for (const notice of emitted) {
							// Keep-warm pings repeat while idle and update in place beside the countdown; discrete events go inline in chat.
							if (notice.kind === "cacheWarming") continue;
							void appendInlineNotice(open, id, notice);
						}
					}
				},
				end: () => {},
			});
		});
		thingHarness(own, ModelProvider, (things) => {
			providers = things.filter((item) => item.granted.has("use"));
			// Save the tier at dispatch; providers like faux may not call the payload hook.
			const capture = (id: ConversationId, model: Model<Api>) => {
				const open = harness.value;
				if (open)
					tracker(open.durable, id).request = {
						provider: model.provider,
						model: model.id,
						settings: settings(model.provider, model, providers),
					};
			};
			return {
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async (_request, api, ctx) => {
							const open = harness.value;
							if (!open) return undefined;
							const track = tracker(open.durable, api.conversationId);
							track.request = undefined;
							// Hydrate prior history before the first request on a cold/idle worker so the very first
							// response after a restart or idle wakeup never loses its cache-miss baseline.
							if (track.needsHistory) {
								const page = await api.entries({ order: "descending" }, 50, undefined, ctx);
								track.resume([...page.items].reverse(), undefined);
							}
							return undefined;
						},
						beforeProviderRequest: ({ model }, api) => {
							capture(api.conversationId, model);
							return undefined;
						},
						afterResponse: async (message, api, ctx) => {
							if (!harness.value || tracker(harness.value.durable, api.conversationId).request) return;
							const provider = (await api.agent(ctx)).model?.provider ?? message.provider;
							const model = api.models.getModel(provider, message.model);
							if (model) capture(api.conversationId, model);
						},
					}),
				],
			};
		});
	});
	host.serve(
		CacheStatus,
		({ session, conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const models = self.get(SessionModels, { workspace: session, agents: "own" });
			self.retryOn(harness);
			const status = self.follow<OpenHarness, Status>(harness, async (open, observer, ctx) => {
				const id = conversationId(conversation);
				const track = tracker(open.durable, id);
				await restore(track, open, id, models, () => providers, ctx);
				track.observers.add(observer);
				return {
					value: track.status(),
					detach: () => {
						track.observers.delete(observer);
					},
				};
			});
			return { status: () => status };
		},
		{ admit: admitBySessionAccess(CacheStatus) },
	);
});
