// The CLI's cache-ttl extension, core/cache-stats and interactive notices, independent of the UI and worker.
import type { AssistantMessage, Usage } from "@earendil-works/pi-roam/v1/worker";

export type CacheModel = {
	providerType: string;
	warm?: boolean;
	retention: "short" | "long";
	promptCache?: { short?: number; long?: number } | undefined;
	readPerMillion: number;
};

export function lifetime(model: string, { providerType, promptCache, retention }: CacheModel) {
	if (promptCache === undefined && /gemini/i.test(model)) return { seconds: 180, approximate: true };
	const seconds =
		promptCache === undefined
			? providerType === "anthropic"
				? 300
				: undefined
			: (promptCache[retention] ?? promptCache.short);
	return seconds === undefined || seconds <= 0 ? undefined : { seconds, approximate: false };
}

export function formatRemaining(remainingMs: number): string {
	const s = Math.ceil(remainingMs / 1000);
	if (s < 60) return `${s}s`;
	const stepped = Math.ceil(s / 30) * 30;
	const m = Math.floor(stepped / 60);
	return stepped % 60 ? `${m}m30s` : `${m}m`;
}

function formatTokens(count: number) {
	if (count < 1000) return count.toString();
	if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1000000) return `${Math.round(count / 1000)}k`;
	if (count < 10000000) return `${(count / 1000000).toFixed(1)}M`;
	return `${Math.round(count / 1000000)}M`;
}

function price(cost: number) {
	return cost >= 0.01 ? ` (~$${cost.toFixed(2)})` : "";
}

export function formatCompaction(tokens: number, cost: number) {
	return `Compaction: ${formatTokens(tokens)} tokens billed${price(cost)}`;
}

function warmPrice(cost: number) {
	return `$${cost >= 0.01 ? cost.toFixed(3) : cost.toFixed(6).replace(/(\.\d{3}\d*?)0+$/, "$1")}`;
}

/** Each ping gets its own permanent row, so lead with its own cost; the total covers pings since the last answer. */
export function formatWarm(cost: number, pings: number, total: number) {
	return `Cache warmed: ${warmPrice(cost)}${pings > 1 ? ` (${pings} pings, ${warmPrice(total)} total)` : ""}`;
}

export type Previous = { prompt: number; key: string; timestamp: number; reportedCache: boolean };
export function promptTokens(usage: Usage) {
	return usage.input + usage.cacheRead + usage.cacheWrite;
}

export function baseline(message: AssistantMessage, previous?: Previous): Previous | undefined {
	const { usage, provider, responseModel, model, timestamp } = message;
	const prompt = promptTokens(usage);
	if (prompt <= 0) return previous;
	return {
		prompt,
		key: `${provider}/${responseModel ?? model}`,
		timestamp,
		reportedCache: usage.cacheRead + usage.cacheWrite > 0 || previous?.reportedCache === true,
	};
}

/** Bill at the actual blended paid rate, including writes. A total miss needs the model's list read rate. */
export function cacheMiss(previous: Previous | undefined, message: AssistantMessage, readPerMillion: number) {
	const { usage, timestamp, provider, model, responseModel } = message;
	if (!previous || (usage.cacheRead + usage.cacheWrite === 0 && !previous.reportedCache)) return;
	const missed = Math.min(previous.prompt, promptTokens(usage)) - usage.cacheRead;
	if (missed <= 1024) return;
	const paid = (usage.cost.input + usage.cost.cacheWrite) / (usage.input + usage.cacheWrite);
	const read = usage.cacheRead > 0 ? usage.cost.cacheRead / usage.cacheRead : readPerMillion / 1_000_000;
	const cost = missed * Math.max(0, paid - read);
	if (missed < 20_000 && cost < 0.1) return;
	let label = "Cache miss";
	const idle = timestamp - previous.timestamp;
	if (`${provider}/${responseModel ?? model}` !== previous.key) label += " after model switch";
	else if (idle >= 300_000) label += ` after ${Math.round(idle / 60_000)}m idle`;
	return `${label}: ${formatTokens(missed)} tokens re-billed${price(cost)}`;
}

const diagnostics = new Map([
	["anthropic_input_transformations", { provider: "Anthropic", type: "thinking_dropped", noun: "thinking block" }],
	["openai_input_transformations", { provider: "OpenAI", type: "reasoning", noun: "reasoning item" }],
]);

export function droppedReasoning(message: AssistantMessage) {
	for (const diagnostic of message.diagnostics ?? []) {
		const kind = diagnostics.get(diagnostic.type);
		const changes = diagnostic.details?.transformations;
		if (!kind || !Array.isArray(changes)) continue;
		let count = 0;
		const reasons = new Set<string>();
		for (const change of changes) {
			if (!change || typeof change !== "object" || Array.isArray(change) || change.type !== kind.type) continue;
			count++;
			if (typeof change.reason === "string") reasons.add(change.reason);
		}
		if (count > 0) return { kind, count, reasons };
	}
}

export type Drop = ReturnType<typeof droppedReasoning>;

/** Providers repeat diagnostics for replayed history. The CLI only warns on an increase or a different kind. */
export function formatDrop(drop: Drop, previous: Drop) {
	if (!drop || (previous?.kind === drop.kind && previous.count >= drop.count)) return;
	const { kind, count, reasons } = drop;
	const why = reasons.size ? `: ${[...reasons].join(", ")}` : "";
	return `${kind.provider} dropped ${count} ${kind.noun}${count === 1 ? "" : "s"}${why} (details in session)`;
}
