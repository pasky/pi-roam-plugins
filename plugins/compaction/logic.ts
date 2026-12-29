// Pure compaction rule matching, sanitization, and safe context-window resolution.

import type { CompactionPolicy, CompactionSettings } from "@earendil-works/pi-roam/v1/worker";
import type { CompactionConfig, CompactionRule } from "./contract.ts";

/** Durable's built-in compaction defaults (`DEFAULT_COMPACTION_POLICY`). */
export const DURABLE_DEFAULTS = {
	enabled: true,
	reserveTokens: 16_384,
	keepRecentTokens: 20_000,
	backgroundTokens: 32_768,
} as const;

/**
 * Minimum active context window (`contextWindow - reserveTokens`) required before applying a
 * `reserveTokens` override. Prevents negative/tiny thresholds when a model still uses a smaller
 * catalog window (e.g. 272k Radius `gpt-6.3-astra` vs 1.05M OpenAI Codex `gpt-6.3-astra`).
 */
export const MIN_ACTIVE_WINDOW = 64_000;

/** One offered model row as seen from `SessionModels.list`. */
export type OfferedProvider = {
	readonly provider: string;
	readonly name: string;
	readonly providerName: string;
	readonly models: readonly {
		readonly model: string;
		readonly contextWindow: number;
	}[];
};

/** Diagnostic entry describing how a rule applied (or was safely skipped) for a concrete model. */
export type ResolvedModelNote = {
	readonly key: string;
	readonly providerName: string;
	readonly model: string;
	readonly contextWindow: number;
	readonly matchedRule: string;
	readonly applied: Partial<CompactionPolicy>;
	readonly skippedReserveReason?: string;
};

/** Result of resolving `CompactionConfig` against a session's offered models. */
export type ResolvedCompaction = {
	readonly settings: CompactionSettings | undefined;
	readonly notes: readonly ResolvedModelNote[];
};

/** Convert a display/provider name such as `"OpenAI Codex"` to `"openai-codex"`. */
export function slugifyProvider(value: string): string {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** Match a single pattern segment against a value, supporting an optional trailing `*` wildcard. */
function segmentMatches(pattern: string, value: string): boolean {
	const p = pattern.trim().toLowerCase();
	const v = value.trim().toLowerCase();
	if (p === "*") return true;
	if (p.endsWith("*")) return v.startsWith(p.slice(0, -1));
	return p === v;
}

/**
 * Return true if `rulePattern` matches the given provider & model.
 *
 * Accepted patterns:
 * - `"<provider>/<model>"` where `<provider>` matches the provider thing UUID, slugified `providerName`
 *   (e.g. `"openai-codex"`), slugified display `name`, or exact lowercased name.
 * - `"<model>"` (no `/`) matching any provider offering that model.
 * Trailing `*` wildcards work on either side.
 */
export function ruleMatches(
	rulePattern: string,
	provider: string,
	providerName: string,
	displayName: string,
	model: string,
): boolean {
	const trimmed = rulePattern.trim();
	if (trimmed === "") return false;
	const slash = trimmed.indexOf("/");
	if (slash === -1) return segmentMatches(trimmed, model);

	const providerPart = trimmed.slice(0, slash);
	const modelPart = trimmed.slice(slash + 1);
	if (providerPart === "" || modelPart === "") return false;
	if (!segmentMatches(modelPart, model)) return false;

	const candidates = [
		provider,
		providerName,
		displayName,
		slugifyProvider(providerName),
		slugifyProvider(displayName),
	];
	return candidates.some((candidate) => candidate !== "" && segmentMatches(providerPart, candidate));
}

function cleanNonNegInt(value: number | undefined): number | undefined {
	if (value === undefined) return undefined;
	if (!Number.isSafeInteger(value) || value < 0) return undefined;
	return value;
}

function sanitizeFields(input: Partial<CompactionPolicy>): Partial<CompactionPolicy> {
	const reserveTokens = cleanNonNegInt(input.reserveTokens);
	const keepRecentTokens = cleanNonNegInt(input.keepRecentTokens);
	const backgroundTokens = cleanNonNegInt(input.backgroundTokens);
	return {
		...(input.enabled === undefined ? {} : { enabled: input.enabled }),
		...(reserveTokens === undefined ? {} : { reserveTokens }),
		...(keepRecentTokens === undefined ? {} : { keepRecentTokens }),
		...(backgroundTokens === undefined ? {} : { backgroundTokens }),
	};
}

/** Normalize and strip invalid/blank rules from a `CompactionConfig`. */
export function sanitizeConfig(config: CompactionConfig): CompactionConfig {
	const base = sanitizeFields(config);
	const rules: CompactionRule[] = [];
	for (const rule of config.rules) {
		const match = rule.match.trim();
		if (match === "") continue;
		const fields = sanitizeFields(rule);
		if (Object.keys(fields).length === 0) continue;
		rules.push({ match, ...fields });
	}
	return { ...base, rules };
}

/**
 * Resolve `config` into Durable's `CompactionSettings` for the session's `providers`.
 * Later matching rules override earlier ones field-by-field. Any `reserveTokens` that would
 * leave less than `MIN_ACTIVE_WINDOW` (64k) or `<= keepRecentTokens` is dropped for that model, a rule's or the policy's.
 */
export function resolveCompactionSettings(
	config: CompactionConfig,
	providers: readonly OfferedProvider[],
): ResolvedCompaction {
	const clean = sanitizeConfig(config);
	const base = sanitizeFields(clean);
	const modelOverrides: Record<string, Partial<CompactionPolicy>> = {};
	const notes: ResolvedModelNote[] = [];

	for (const row of providers) {
		for (const item of row.models) {
			let merged: Partial<CompactionPolicy> = {};
			let matchedRule = "";
			for (const rule of clean.rules) {
				if (!ruleMatches(rule.match, row.provider, row.providerName, row.name, item.model)) continue;
				const { match, ...fields } = rule;
				merged = { ...merged, ...fields };
				matchedRule = match;
			}
			const applied: Partial<CompactionPolicy> = { ...merged };
			const keepRecent = applied.keepRecentTokens ?? base.keepRecentTokens ?? DURABLE_DEFAULTS.keepRecentTokens;
			const leaves = (reserve: number) => item.contextWindow - reserve;
			const fits = (reserve: number) => leaves(reserve) >= MIN_ACTIVE_WINDOW && leaves(reserve) > keepRecent;
			const reserve = applied.reserveTokens ?? base.reserveTokens;
			let skippedReserveReason: string | undefined;
			if (reserve !== undefined && !fits(reserve)) {
				skippedReserveReason = `Skipped reserveTokens=${reserve} for ${item.contextWindow}-token window (would leave ${leaves(reserve)} tokens)`;
				// Without one of its own the model gets the policy's: Durable's default stands in when that doesn't fit either.
				if (base.reserveTokens !== undefined && !fits(base.reserveTokens))
					applied.reserveTokens = DURABLE_DEFAULTS.reserveTokens;
				else delete applied.reserveTokens;
			}
			if (matchedRule === "" && skippedReserveReason === undefined) continue;

			const key = `${row.provider}/${item.model}`;
			if (Object.keys(applied).length > 0) {
				modelOverrides[key] = applied;
			}
			notes.push({
				key,
				providerName: row.providerName,
				model: item.model,
				contextWindow: item.contextWindow,
				matchedRule,
				applied,
				...(skippedReserveReason === undefined ? {} : { skippedReserveReason }),
			});
		}
	}

	const hasBase = Object.keys(base).length > 0;
	const hasOverrides = Object.keys(modelOverrides).length > 0;
	if (!hasBase && !hasOverrides) {
		return { settings: undefined, notes };
	}
	return {
		settings: {
			...base,
			...(hasOverrides ? { modelOverrides } : {}),
		},
		notes,
	};
}
