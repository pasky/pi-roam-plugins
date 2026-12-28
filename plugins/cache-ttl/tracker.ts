import type { Context, FollowObserver } from "@earendil-works/pi-roam/v1";
import type {
	AgentState,
	AssistantMessage,
	EntryRecord,
	LiveState,
	UsageState,
} from "@earendil-works/pi-roam/v1/worker";
import type { Notice, Status } from "./contract.ts";
import {
	baseline,
	type CacheModel,
	cacheMiss,
	type Drop,
	droppedReasoning,
	formatCompaction,
	formatDrop,
	formatWarm,
	lifetime,
	type Previous,
	promptTokens,
} from "./logic.ts";

type Ledger = UsageState["models"];
/** Durable selects a provider thing id, but pi-ai replies (including warms) carry the native provider id. */
export type Request = { provider: string; model: string; settings: CacheModel };

/** A commit's facts for one conversation. Durable makes no ordering promise within the commit. */
export type Changes = {
	live?: LiveState;
	agent?: AgentState;
	ledger?: Ledger;
	usageOnly?: boolean;
	entries?: EntryRecord[];
	compaction?: { id: number; terminal: boolean };
};

/** Spend outside assistant entries: the caller checks the other writes in the same commit before attributing it. */
function spend(previous: Ledger, current: Ledger) {
	const deltas = [];
	for (const [key, usage] of Object.entries(current)) {
		const before = previous[key];
		if (before === usage) continue;
		const prompt = promptTokens(usage) - (before ? promptTokens(before) : 0);
		const output = usage.output - (before?.output ?? 0);
		if (prompt + output <= 0) continue;
		const cached = usage.cacheRead + usage.cacheWrite - (before?.cacheRead ?? 0) - (before?.cacheWrite ?? 0);
		const cost = Math.max(0, usage.cost.total - (before?.cost.total ?? 0));
		deltas.push({ key, prompt, output, cached, cost });
	}
	return deltas;
}

/** Worker-local, one per conversation. Keep no message content, stream partials or request bodies. */
export class Tracker {
	readonly observers = new Set<FollowObserver<Status>>();
	request?: Request;
	#busy: boolean | undefined;
	#selected: string | undefined;
	#ledger: Ledger | undefined;
	#previous: Previous | undefined;
	#drop: Drop;
	#lastEntry = 0;
	#entry: ReturnType<typeof cacheEntry>;
	#warm = { pings: 0, cost: 0 };
	#compactions = new Map<number, { tokens: number; cost: number }>();
	#notices: Notice[] = [];
	#runNoticeKinds = new Set<Notice["kind"]>();
	#toolsRunning = false;
	#held: Notice[] = [];

	status(): Status {
		const entry = this.#entry;
		if (!this.#busy && entry && entry.key === this.#selected) {
			return { countdown: { expires: entry.expires, approximate: entry.approximate }, notices: this.#notices };
		}
		return { notices: this.#notices };
	}

	/** The worker may start on a session with history. Never replace a commit received during the reads. */
	seed(live: LiveState | undefined, agent: AgentState | undefined, ledger: Ledger | undefined) {
		if (this.#busy === undefined) this.#toolsRunning = toolsRunning(live);
		this.#busy ??= busy(live);
		this.#selected ??= selected(agent);
		this.#ledger ??= ledger ?? {};
	}

	get needsHistory() {
		return this.#lastEntry === 0;
	}

	/** Resume a bounded tail in entry order, silently: no popups for old billing events. */
	resume(entries: readonly EntryRecord[], model: Request | undefined) {
		if (!this.needsHistory) return;
		for (const entry of entries) this.#record(entry, model, undefined);
	}

	/** Upgrade the recovered TTL countdown once the model definition finishes loading, if no newer entry arrived. */
	applyRecoveredModel(lastEntryId: number, model: Request, context: Context) {
		if (this.#lastEntry !== lastEntryId || this.#lastMessage === undefined) return;
		const before = this.observers.size ? this.status() : undefined;
		if (promptTokens(this.#lastMessage.usage) > 0) {
			this.#entry = cacheEntry(this.#lastMessage, model);
		}
		if (!before) return;
		const value = this.status();
		if (
			before.countdown?.expires === value.countdown?.expires &&
			before.countdown?.approximate === value.countdown?.approximate
		)
			return;
		for (const observer of this.observers)
			observer.advance({ kind: "value", value, retired: false, ops: [["r", value]] }, context);
	}

	#lastMessage: AssistantMessage | undefined;

	commit(changes: Changes, now: number, context: Context): readonly Notice[] {
		const { live, agent, ledger, entries, compaction } = changes;
		// Stream partials and tool progress do not tick the UI.
		if (!ledger && !entries && !compaction && !agent && busy(live) === this.#busy) return [];
		const emitted: Notice[] = [];
		const before = this.observers.size ? this.status() : undefined;
		const wasBusy = this.#busy === true;
		if (live) this.#busy = busy(live);
		if (agent) this.#selected = selected(agent);
		const hasAnswer = entries?.some((entry) => entry.kind === "pi.assistant");
		const deltas = ledger && this.#ledger && !hasAnswer ? spend(this.#ledger, ledger) : [];
		if (ledger) this.#ledger = ledger;
		if (compaction) {
			// A non-blocking compaction can queue the summary for later. The task, not the summary entry,
			// shares the usage commit. Count any charged retries too.
			const sum = this.#compactions.get(compaction.id) ?? { tokens: 0, cost: 0 };
			for (const delta of deltas) {
				sum.tokens += delta.prompt + delta.output;
				sum.cost += delta.cost;
			}
			if (compaction.terminal) {
				this.#compactions.delete(compaction.id);
				if (sum.tokens) this.#notice("compactionCosts", formatCompaction(sum.tokens, sum.cost), now, emitted);
			} else if (sum.tokens) this.#compactions.set(compaction.id, sum);
		} else if (changes.usageOnly && deltas.length === 1) {
			// pi.providers writes only pi.usage for its one-token replays. No event or send timestamp is stored.
			const delta = deltas[0]!;
			const entry = this.#entry;
			if (entry?.warm && entry.usageKey === delta.key && delta.cached > 0 && delta.output <= 1 && this.#previous) {
				this.#previous = { ...this.#previous, timestamp: now, prompt: delta.prompt, reportedCache: true };
				this.#entry = { ...entry, expires: now + entry.ttlMs };
				this.#warm = { pings: this.#warm.pings + 1, cost: this.#warm.cost + delta.cost };
				this.#notice("cacheWarming", formatWarm(delta.cost, this.#warm.pings, this.#warm.cost), now, emitted);
			}
		}
		if (entries) {
			for (const entry of entries) this.#record(entry, undefined, now, emitted);
		}
		// Keep notices emitted during a multi-step run alive through the run and anchor expiry to run completion.
		if (this.#runNoticeKinds.size > 0 && ((wasBusy && !this.#busy) || (this.#busy && hasAnswer))) {
			this.#notices = this.#notices.map((notice) =>
				this.#runNoticeKinds.has(notice.kind) ? { ...notice, at: now } : notice,
			);
			if (wasBusy && !this.#busy) this.#runNoticeKinds.clear();
		}
		if (!before) return emitted;
		const value = this.status();
		if (
			before.notices === value.notices &&
			before.countdown?.expires === value.countdown?.expires &&
			before.countdown?.approximate === value.countdown?.approximate
		)
			return emitted;
		for (const observer of this.observers)
			observer.advance({ kind: "value", value, retired: false, ops: [["r", value]] }, context);
		return emitted;
	}

	/**
	 * The notices to write into the transcript now, given what a commit emitted. None while a tool runs: an entry after
	 * its call makes Pi Roam start another "Working…" line below, counting from zero. They come once the tools are done;
	 * of several warmings only the last, which has their total.
	 */
	due(emitted: readonly Notice[], live: LiveState | undefined): readonly Notice[] {
		if (live) this.#toolsRunning = toolsRunning(live);
		for (const notice of emitted) {
			if (notice.kind === "cacheWarming") this.#held = this.#held.filter((held) => held.kind !== notice.kind);
			this.#held.push(notice);
		}
		if (this.#toolsRunning || this.#held.length === 0) return [];
		return this.#held.splice(0);
	}

	#notice(kind: Notice["kind"], text: string | undefined, at: number, emitted?: Notice[]) {
		if (!text) return;
		const notice: Notice = { kind, text, at };
		this.#notices = [...this.#notices.filter((item) => item.kind !== kind), notice];
		if (this.#busy) this.#runNoticeKinds.add(kind);
		emitted?.push(notice);
	}

	#record(entry: EntryRecord, recovered: Request | undefined, now: number | undefined, emitted?: Notice[]) {
		if (entry.id <= this.#lastEntry) return;
		if (entry.head !== undefined) {
			this.#lastEntry = entry.id;
			this.#lastMessage = undefined;
			this.#previous = undefined;
			this.#entry = undefined;
			this.#warm = { pings: 0, cost: 0 };
		}
		if (entry.kind !== "pi.assistant") return;
		const message = entry.model?.[0];
		if (message?.role !== "assistant") return;
		this.#lastEntry = entry.id;
		this.#lastMessage = message;
		const request = now === undefined ? recovered : this.request;
		const matched = request?.model === message.model ? request : undefined;
		const drop = droppedReasoning(message);
		if (now !== undefined) {
			this.#notice(
				"cacheMisses",
				cacheMiss(this.#previous, message, matched?.settings.readPerMillion ?? 0),
				now,
				emitted,
			);
			this.#notice("reasoningDrops", formatDrop(drop, this.#drop), now, emitted);
		}
		this.#previous = baseline(message, this.#previous);
		this.#drop = drop;
		this.#warm = { pings: 0, cost: 0 };
		if (promptTokens(message.usage) > 0) {
			this.#entry = cacheEntry(message, matched);
		}
	}
}

function selected(agent?: AgentState) {
	return agent?.model && `${agent.model.provider}/${agent.model.modelId}`;
}

function busy(live?: LiveState) {
	return !!(live?.run || live?.generation || live?.compactions?.length);
}

function toolsRunning(live?: LiveState) {
	return live?.tools?.some((tool) => tool.status !== "done") === true;
}

function cacheEntry(message: AssistantMessage, request?: Request) {
	const settings = request?.settings;
	const ttl = lifetime(
		message.model,
		settings ?? { providerType: message.provider, retention: "short", readPerMillion: 0 },
	);
	if (!ttl) return;
	const at = message.timestamp + (ttl.approximate ? (message.durationMs ?? 0) : 0);
	return {
		key: `${request?.provider ?? message.provider}/${message.model}`,
		usageKey: `${message.provider}/${message.model}`,
		ttlMs: ttl.seconds * 1000,
		approximate: ttl.approximate,
		expires: at + ttl.seconds * 1000,
		warm: settings?.warm === true && !!settings.promptCache && promptTokens(message.usage) > 0,
	};
}
