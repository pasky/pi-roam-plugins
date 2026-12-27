// Pure summarization logic for pasky.session-summary: model auto-detection & candidate resolution, Durable transcript
// compaction to compact prompt text, prompt construction (full & incremental), summary sanitization, and error/cost
// formatting. Kept free of Chord/DOM imports so every piece is directly unit-testable.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId, ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { SummarySettings } from "./contract.ts";

/**
 * Models tried in priority order when no explicit model is configured.
 * Entries are either `providerType/modelId` (exact provider type) or a bare `modelId`, matched by exact id first and
 * then by `vendor/<id>` suffix (OpenRouter-style ids). Bare ids never match providers in `AUTO_DETECT_SKIP_PROVIDERS`.
 */
export const AUTO_DETECT_MODELS = [
	// ChatGPT-subscription Codex: covered by subscription with no per-token cost; luna is the smallest model it serves.
	"openai-codex/gpt-5.6-luna",
	"openai-codex/gpt-6-luna",
	"gpt-5.4-nano",
	"gpt-5.4-mini",
	"gemini-3.1-flash-lite",
	"gemini-3-flash-preview",
	"gemini-3.8-flash",
	"claude-haiku-4-5", // anthropic / radius id
	"claude-haiku-4.5", // openrouter id (anthropic/claude-haiku-4.5)
	"gpt-5.6-luna",
] as const;

/**
 * Providers that only serve their own agent models and reject generic small models (e.g. ChatGPT-OAuth Codex rejects
 * generic OpenAI models like `gpt-5.4-mini`).
 */
export const AUTO_DETECT_SKIP_PROVIDERS: ReadonlySet<string> = new Set(["openai-codex"]);

/** Maximum characters kept for a generated session summary name (fits well inside Pi Roam's NAME_MAX). */
export const SUMMARY_NAME_MAX = 100;

/** LLM call deadline in milliseconds so a hung provider request never pins `pending` forever. */
export const LLM_TIMEOUT_MS = 60_000;

/** System prompt for single-line coding session summarization. */
export const SUMMARY_SYSTEM_PROMPT = "You are a concise summarizer. Output a single line summary of a coding session.";

/** A model provider available to the session, normalized for candidate matching. */
export type AvailableProvider = {
	readonly providerId: ProviderId;
	readonly providerType: ProviderTypeId;
	readonly name: string;
	readonly providerName: string;
	readonly signedIn: boolean;
	readonly models: readonly ModelId[];
};

/** One resolved summary model candidate to try in order. */
export type SummaryCandidate = {
	readonly providerId: ProviderId;
	readonly providerType: ProviderTypeId;
	readonly modelId: ModelId;
	readonly displayName: string;
	readonly explicit: boolean;
};

/** Candidate key stored in `rejectedModels` when an auto-detected model fails with a provider error. */
export function candidateKey(providerId: string, modelId: string): string {
	return `${providerId}/${modelId}`;
}

/**
 * Resolves an ordered list of summary model candidates from `providers` according to `config`, skipping any
 * auto-detected candidates already in `rejectedModels`.
 */
export function selectSummaryCandidates(
	providers: readonly AvailableProvider[],
	config: Pick<SummarySettings, "provider" | "model">,
	rejectedModels: ReadonlySet<string> = new Set(),
): SummaryCandidate[] {
	const rawProvider = config.provider.trim();
	const rawModel = config.model.trim();

	// Support `provider/model` typed into the model field when provider is left blank.
	let explicitProvider = rawProvider;
	let explicitModel = rawModel;
	if (explicitProvider === "" && explicitModel.includes("/")) {
		const slash = explicitModel.indexOf("/");
		const maybeProvider = explicitModel.slice(0, slash);
		const maybeModel = explicitModel.slice(slash + 1);
		if (providers.some((p) => matchesProviderSelector(p, maybeProvider))) {
			explicitProvider = maybeProvider;
			explicitModel = maybeModel;
		}
	}

	const signedIn = providers.filter((p) => p.signedIn);

	// 1. Both explicit provider and model configured.
	if (explicitProvider !== "" && explicitModel !== "") {
		const matchingProviders = providers.filter((p) => matchesProviderSelector(p, explicitProvider));
		const out: SummaryCandidate[] = [];
		for (const p of matchingProviders) {
			const match = matchModelId(p.models, explicitModel);
			if (match !== undefined) out.push(toCandidate(p, match, true));
		}
		return out;
	}

	// 2. Explicit model only (across all signed-in non-skipped providers, or any matching signed-in provider).
	if (explicitModel !== "") {
		const generic = signedIn.filter((p) => !AUTO_DETECT_SKIP_PROVIDERS.has(p.providerType));
		const out: SummaryCandidate[] = [];
		for (const p of generic) {
			const match = matchModelId(p.models, explicitModel);
			if (match !== undefined) out.push(toCandidate(p, match, true));
		}
		if (out.length > 0) return out;
		// Fall back to skipped providers (e.g. user explicitly typed `gpt-5.6-luna` with only Codex signed in).
		for (const p of signedIn) {
			if (!AUTO_DETECT_SKIP_PROVIDERS.has(p.providerType)) continue;
			const match = matchModelId(p.models, explicitModel);
			if (match !== undefined) out.push(toCandidate(p, match, true));
		}
		return out;
	}

	// 3. Explicit provider only, or full auto-detect: walk AUTO_DETECT_MODELS in priority order.
	const pool =
		explicitProvider !== "" ? signedIn.filter((p) => matchesProviderSelector(p, explicitProvider)) : signedIn;
	const seen = new Set<string>();
	const out: SummaryCandidate[] = [];

	for (const entry of AUTO_DETECT_MODELS) {
		const slash = entry.indexOf("/");
		const wantedProvider = slash >= 0 ? entry.slice(0, slash) : undefined;
		const wantedModel = slash >= 0 ? entry.slice(slash + 1) : entry;

		const candidatesForEntry = pool.filter((p) => {
			if (wantedProvider !== undefined) return p.providerType === wantedProvider;
			if (explicitProvider !== "") return true;
			return !AUTO_DETECT_SKIP_PROVIDERS.has(p.providerType);
		});

		// Exact model id matches before vendor-prefixed suffix matches (`anthropic/claude-haiku-4.5`).
		for (const exactOnly of [true, false]) {
			for (const p of candidatesForEntry) {
				const match = exactOnly
					? p.models.find((m) => m === wantedModel)
					: p.models.find((m) => m.endsWith(`/${wantedModel}`));
				if (match === undefined) continue;
				const key = candidateKey(p.providerId, match);
				if (seen.has(key)) continue;
				if (explicitProvider === "" && rejectedModels.has(key)) continue;
				seen.add(key);
				out.push(toCandidate(p, match, explicitProvider !== ""));
			}
		}
	}

	return out;
}

function toCandidate(provider: AvailableProvider, modelId: ModelId, explicit: boolean): SummaryCandidate {
	return {
		providerId: provider.providerId,
		providerType: provider.providerType,
		modelId,
		displayName: `${provider.providerType}/${modelId}`,
		explicit,
	};
}

function matchesProviderSelector(provider: AvailableProvider, selector: string): boolean {
	const needle = selector.toLowerCase();
	return (
		provider.providerId.toLowerCase() === needle ||
		provider.providerType.toLowerCase() === needle ||
		provider.name.toLowerCase() === needle ||
		provider.providerName.toLowerCase() === needle
	);
}

function matchModelId(models: readonly ModelId[], wanted: string): ModelId | undefined {
	return models.find((m) => m === wanted) ?? models.find((m) => m.endsWith(`/${wanted}`));
}

/** Rough token estimate: ~4 chars per token. */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/** Extracted conversation text and metadata from Durable transcript entries. */
export type ExtractedConversation = {
	readonly conversation: string;
	readonly tokens: number;
	readonly firstUserMessage: string;
	readonly latestCompaction: string | undefined;
};

/**
 * Builds a compact conversation string from Durable `EntryRecord`s: user said text (stripping `<sender>` blocks and
 * `<mention>` expansions), assistant prose + `[tool call: <name>]` markers, compact `[tool result: N bytes]` markers,
 * and compaction/handoff summaries.
 */
export function buildConversationFromEntries(entries: readonly EntryRecord[]): ExtractedConversation {
	const lines: string[] = [];
	let firstUserMessage = "";
	let latestCompaction: string | undefined;
	const encoder = new TextEncoder();

	for (const entry of entries) {
		if (entry.kind === "pi.compaction") {
			const summary = extractCompactionText(entry);
			if (summary !== "") {
				latestCompaction = summary;
				lines.push(`[compaction summary: ${summary}]`);
			}
			continue;
		}

		if (entry.kind === "pi.reset") {
			const first = entry.model?.[0];
			if (first?.role === "user") {
				const handoff = renderTextParts(first.content).trim();
				if (handoff !== "") {
					lines.push(`[handoff: ${handoff}]`);
					if (firstUserMessage === "") firstUserMessage = handoff;
				}
			}
			continue;
		}

		for (const message of entry.model ?? []) {
			if (message.role === "user") {
				const text = extractUserText(entry, message.content).trim();
				if (text !== "") {
					lines.push(`User: ${text}`);
					if (firstUserMessage === "") firstUserMessage = text;
				}
			} else if (message.role === "assistant") {
				const text = renderAssistantContent(message.content).trim();
				if (text !== "") lines.push(`Assistant: ${text}`);
			} else if (message.role === "toolResult") {
				const contentStr = renderTextParts(message.content);
				const bytes = encoder.encode(contentStr).length;
				lines.push(`[tool result: ${bytes} bytes]`);
			}
		}
	}

	const conversation = lines.join("\n");
	return {
		conversation,
		tokens: estimateTokens(conversation),
		firstUserMessage,
		latestCompaction,
	};
}

function extractUserText(entry: EntryRecord, content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	if (inputAuthor(entry) !== undefined) {
		const parts = saidParts<{ readonly type: string; readonly text?: string }>(content, entry);
		return parts
			.filter((part) => part.type === "text" && typeof part.text === "string")
			.map((part) => part.text as string)
			.join("\n");
	}
	return renderTextParts(content);
}

function extractCompactionText(entry: EntryRecord): string {
	const data = entry.data;
	if (data !== null && typeof data === "object" && !Array.isArray(data)) {
		const summary = (data as Record<string, unknown>).summary;
		if (typeof summary === "string" && summary.trim() !== "") return summary.trim();
	}
	const modelText = (entry.model ?? [])
		.map((m) => renderTextParts(m.content).trim())
		.filter(Boolean)
		.join("\n")
		.trim();
	return modelText;
}

function renderTextParts(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const b = block as { readonly type?: unknown; readonly text?: unknown };
		if (b.type === "text" && typeof b.text === "string") parts.push(b.text);
	}
	return parts.join("\n");
}

function renderAssistantContent(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const b = block as { readonly type?: unknown; readonly text?: unknown; readonly name?: unknown };
		if (b.type === "text" && typeof b.text === "string") parts.push(b.text);
		else if (b.type === "toolCall" && typeof b.name === "string") parts.push(`[tool call: ${b.name}]`);
	}
	return parts.join("\n");
}

/** Builds the user prompt for either a full re-summary or an incremental update over `lastSummary`. */
export function buildSummaryPrompt(input: {
	readonly conversation: string;
	readonly lastSummary: string;
	readonly shouldResummarize: boolean;
}): string {
	if (input.shouldResummarize || input.lastSummary === "") {
		return [
			"Summarize this coding session in a SINGLE SHOT line (max ~80 chars).",
			"Highlight: headline of the current problem the user is working on (taking into account current progress, and immediate next step if outlined).",
			"Be maximally specific and concrete.",
			"",
			"<conversation>",
			input.conversation,
			"</conversation>",
		].join("\n");
	}
	return [
		"Here is the previous one-line summary of this coding session:",
		`<summary>${sanitizeSummary(input.lastSummary)}</summary>`,
		"",
		"Here is the conversation since that summary was generated:",
		"<conversation>",
		input.conversation,
		"</conversation>",
		"",
		"Update the summary ONLY if the conversation means a major update - default should be to repeat it verbatim.",
		"If nothing material changed, return the previous summary exactly.",
		"Output only the plain summary line with no <summary> tags, quotes, or preamble.",
		"Summarize this coding session (not just progress from last time!) in a SINGLE SHOT line (max ~80 chars).",
		"Highlight: headline of the current problem the user is working on - in the whole session, not just the <conversation> increment (taking into account current progress, and immediate next step if outlined).",
		"Be maximally specific and concrete.",
	].join("\n");
}

/**
 * Cleans an LLM summary into a safe, single-line Pi Roam session name: replaces control chars and newlines with
 * spaces, strips echoed `<summary>` tags and accidental surrounding quotes/backticks, and caps length without
 * splitting a UTF-16 surrogate pair.
 */
export function sanitizeSummary(raw: string, maxChars: number = SUMMARY_NAME_MAX): string {
	let text = raw.replace(/[\s\p{Cc}]+/gu, " ").trim();
	// Unwrap outer echoed <summary>…</summary> wrappers (including nested, quoted, or truncated outer tags)
	// without touching legitimate inner `<summary>` mentions inside a title (e.g. HTML/Markdown discussions).
	for (;;) {
		const prev = text;
		const hadLeadingTag = /^<summary>\s*/i.test(text);
		text = text.replace(/^(?:<\/?summary>\s*)+/i, "").trim();
		text = text.replace(/(?:\s*<\/?summary>)+$/i, "").trim();
		if (hadLeadingTag) {
			// If max_tokens truncated a trailing closing tag (e.g. `</` or `</sum`), trim that fragment too.
			text = text.replace(/\s*<\/(?:s(?:u(?:m(?:m(?:a(?:r(?:y)?)?)?)?)?)?)?$/i, "").trim();
		}
		if (
			text.length >= 2 &&
			((text.startsWith('"') && text.endsWith('"')) ||
				(text.startsWith("'") && text.endsWith("'")) ||
				(text.startsWith("`") && text.endsWith("`")))
		) {
			text = text.slice(1, -1).trim();
		}
		if (text === prev) break;
	}
	return clampName(text, maxChars);
}

/** Derives a clean fallback session name from a first user message (for Reset summary). */
export function nameFromFirstMessage(said: string, maxChars: number = SUMMARY_NAME_MAX): string {
	const cleaned = said.replace(/[\s\p{Cc}]+/gu, " ").trim();
	return clampName(cleaned, maxChars);
}

function clampName(text: string, maxChars: number): string {
	if (text.length <= maxChars) return text;
	const end = /[\uD800-\uDBFF]/.test(text[maxChars - 1] ?? "") ? maxChars - 1 : maxChars;
	return text.slice(0, end).trimEnd();
}

/** Extracts a concise error code/message from a provider error response (which may be a JSON payload). */
export function extractErrorCode(errorMessage: string): string {
	const raw = errorMessage.trim() || "unknown provider error";
	try {
		const parsed = JSON.parse(raw) as {
			readonly detail?: string | { readonly code?: unknown; readonly message?: unknown };
			readonly error?: { readonly code?: unknown; readonly message?: unknown };
		};
		const code =
			(typeof parsed?.detail === "object" && parsed.detail !== null ? parsed.detail.code : undefined) ??
			parsed?.error?.code ??
			parsed?.error?.message ??
			(typeof parsed?.detail === "string" ? parsed.detail : undefined) ??
			raw;
		return String(code).slice(0, 120);
	} catch {
		return raw.slice(0, 120);
	}
}

/** Formats a USD cost figure compactly (`$0` when zero, `$0.0012` otherwise). */
export function formatUsd(amount: number): string {
	return amount > 0 ? `$${amount.toFixed(4)}` : "$0";
}
