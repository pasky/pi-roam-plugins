// Pure mode-matching, cycling, lookup, and prompt formatting logic (browser, worker, and test safe).

import { type ModelChoice, THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { ModeEntry } from "./contract.ts";

/** Normalize a mode name entered by a person or agent. */
export function normalizeModeName(raw: string): string {
	return raw.trim().replace(/\s+/g, " ");
}

/** Whether `entry` participates in Ctrl+Space cycling (omitted or `true` => included). */
export function isInCycle(entry: ModeEntry): boolean {
	return entry.cycle !== false;
}

/** Look up the model info for `choice` among offered provider rows. */
function findOfferedModel(
	choice: ModelChoice,
	models: readonly ProviderRows[] | undefined,
): ProviderRows["models"][number] | undefined {
	if (models === undefined) return undefined;
	const row = models.find((entry) => entry.provider === choice.provider);
	return row?.models.find((info) => info.model === choice.model);
}

/**
 * The effective thinking level a `ModelChoice` runs at for `models`: mirrors `pi.providers`' `levelRunAt` clamping
 * (if the model doesn't reason, `"off"`; if it offers `level`, that level; else the next higher offered level, else its
 * highest offered level). Without `models`, returns `choice.thinking` unchanged.
 */
export function effectiveThinking(choice: ModelChoice, models?: readonly ProviderRows[]): ThinkingLevel {
	const info = findOfferedModel(choice, models);
	if (info === undefined) return choice.thinking;
	if (!info.reasoning) return "off";
	const levels = info.thinkingLevels;
	if (levels.length === 0) return choice.thinking;
	const asked = THINKING_LEVELS.indexOf(choice.thinking);
	return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? "off";
}

/** Whether two model choices match on provider, model, and effective thinking level. */
export function sameEffectiveChoice(a: ModelChoice, b: ModelChoice, models?: readonly ProviderRows[]): boolean {
	if (a.provider !== b.provider || a.model !== b.model) return false;
	if (a.thinking === b.thinking) return true;
	return effectiveThinking(a, models) === effectiveThinking(b, models);
}

/** Find the first configured mode matching `current` (stateless derivation). */
export function matchActiveMode(
	modes: readonly ModeEntry[],
	current: ModelChoice | null | undefined,
	models?: readonly ProviderRows[],
): ModeEntry | undefined {
	if (current == null) return undefined;
	// Prefer exact thinking match first so two modes on the same model with clamped levels disambiguate cleanly.
	const exact = modes.find(
		(entry) =>
			entry.model.provider === current.provider &&
			entry.model.model === current.model &&
			entry.model.thinking === current.thinking,
	);
	if (exact !== undefined) return exact;
	return modes.find((entry) => sameEffectiveChoice(entry.model, current, models));
}

/**
 * Next mode when pressing Ctrl+Space: cycles through entries with `isInCycle(entry)` in list order.
 * If the current choice matches a cycle mode, advances to the next one (wrapping around); otherwise jumps to the first
 * cycle mode. Returns `undefined` if no modes are marked for cycling.
 */
export function nextCycleMode(
	modes: readonly ModeEntry[],
	current: ModelChoice | null | undefined,
	models?: readonly ProviderRows[],
): ModeEntry | undefined {
	const cycleModes = modes.filter(isInCycle);
	if (cycleModes.length === 0) return undefined;
	const active = matchActiveMode(cycleModes, current, models);
	if (active === undefined) return cycleModes[0];
	const idx = cycleModes.indexOf(active);
	return cycleModes[(idx + 1) % cycleModes.length];
}

/** Find a mode by name: exact match first, then case-insensitive trimmed match. */
export function findModeByName(modes: readonly ModeEntry[], rawName: string): ModeEntry | undefined {
	const name = normalizeModeName(rawName);
	if (name === "") return undefined;
	const exact = modes.find((entry) => entry.name === name);
	if (exact !== undefined) return exact;
	const lower = name.toLowerCase();
	return modes.find((entry) => entry.name.toLowerCase() === lower);
}

/** Sanitize and deduplicate a modes list (preserving order; keeping first occurrence on case-insensitive collision). */
export function sanitizeModes(modes: readonly ModeEntry[]): ModeEntry[] {
	const seen = new Set<string>();
	const result: ModeEntry[] = [];
	for (const entry of modes) {
		const name = normalizeModeName(entry.name);
		if (name === "") continue;
		const key = name.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push({
			name,
			model: {
				provider: entry.model.provider,
				model: entry.model.model,
				thinking: entry.model.thinking,
			},
			...(entry.color === undefined ? {} : { color: entry.color }),
			...(entry.cycle === undefined ? {} : { cycle: entry.cycle }),
		});
	}
	return result;
}

/** Insert `entry` or update an existing mode matching its name (case-insensitive) in place. */
export function upsertMode(modes: readonly ModeEntry[], rawEntry: ModeEntry): ModeEntry[] {
	const name = normalizeModeName(rawEntry.name);
	if (name === "") return [...modes];
	const clean: ModeEntry = {
		name,
		model: {
			provider: rawEntry.model.provider,
			model: rawEntry.model.model,
			thinking: rawEntry.model.thinking,
		},
		...(rawEntry.color === undefined ? {} : { color: rawEntry.color }),
		...(rawEntry.cycle === undefined ? {} : { cycle: rawEntry.cycle }),
	};
	const lower = name.toLowerCase();
	const index = modes.findIndex((entry) => entry.name.toLowerCase() === lower);
	if (index === -1) return [...modes, clean];
	const next = [...modes];
	next[index] = clean;
	return next;
}

/** Human-readable display label for a mode's model + thinking (uses offered model name when available). */
export function formatModeModel(choice: ModelChoice, models?: readonly ProviderRows[]): string {
	const info = findOfferedModel(choice, models);
	const modelLabel = info?.name ?? choice.model;
	const level = effectiveThinking(choice, models);
	if (info !== undefined && !info.reasoning) return modelLabel;
	return `${modelLabel} · ${level}`;
}

/**
 * Compact system prompt section advertising available mode names (no raw provider UUIDs).
 * Returns `undefined` when no modes are configured so empty configs add zero tokens.
 */
export function formatModesPrompt(modes: readonly ModeEntry[]): string | undefined {
	if (modes.length === 0) return undefined;
	const items = modes.map((entry) => `${entry.name} (${entry.model.model}, ${entry.model.thinking})`).join(", ");
	return [
		`Named model+thinking presets: ${items}.`,
		"When asked to spawn a subagent or switch models using a mode name (unless an @mode mention already gave its provider/model/thinking), call `pasky__modes__modes__get({ mode })` in the same Code Mode script to resolve it to a `ModelChoice` for `pi__subagents__tools__spawn`, `update`, or `pi__sessions__session__configure`.",
	].join("\n");
}
