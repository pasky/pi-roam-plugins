// Pure decision logic for pasky.sticky-defaults.

import type { PersonId } from "@earendil-works/pi-roam/v1";
import { inputAuthor, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";

/** Minimal Durable entry shape inspected to detect a brand-new person-started session. */
export type EntryLike = {
	readonly kind: string;
	readonly data?: unknown;
};

/**
 * Returns whether two model choices select the exact same provider, model, and thinking level.
 */
export function sameModelChoice(a: ModelChoice | null | undefined, b: ModelChoice | null | undefined): boolean {
	if (a == null || b == null) return a === b;
	return a.provider === b.provider && a.model === b.model && a.thinking === b.thinking;
}

/**
 * Given the newest entries of the main conversation (in descending order, plus `more`), returns the `PersonId` if
 * this is the very first turn of a brand-new person-started session:
 * - No truncation (`more === false`),
 * - No `pi.assistant` entry yet,
 * - The earliest harness input entry was authored by a person (`author.kind === "person"`).
 *
 * Agent-spawned sessions (e.g. side agents, agent-to-agent) and plugin/webhook sessions return `undefined`.
 */
export function firstPersonAuthor(descendingEntries: readonly EntryLike[], more: boolean): PersonId | undefined {
	if (more) return undefined;
	if (descendingEntries.some((entry) => entry.kind === "pi.assistant")) return undefined;
	for (let i = descendingEntries.length - 1; i >= 0; i--) {
		const author = inputAuthor(descendingEntries[i]);
		if (author !== undefined) {
			return author.kind === "person" ? author.person : undefined;
		}
	}
	return undefined;
}
