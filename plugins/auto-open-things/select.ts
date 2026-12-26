// Pure selection and storage parsing for auto-opening session things.

import type { ManagedRow, ThingId } from "@earendil-works/pi-roam/v1";

/** Thing kinds that auto-open beside the chat on desktop when newly created in a session. */
export const AUTO_OPEN_KINDS: ReadonlySet<string> = new Set([
	"pi.html-widgets.widget",
	"pi.canvas.board",
	"pi.markdown-documents.document",
]);

/** Maximum number of seen thing IDs kept per session in browser storage. */
export const MAX_SEEN_IDS = 500;

/** The subset of `ManagedRow` fields needed to decide whether a thing should auto-open. */
export type CandidateRow = Pick<ManagedRow, "thing" | "kind" | "fixed" | "hidden" | "letIn" | "available" | "blocked">;

/** Parses a stored array of seen thing IDs (trust boundary for browser storage). */
export function parseSeenIds(value: unknown): readonly string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const entry of value) {
		if (typeof entry !== "string" || entry === "") return undefined;
		if (seen.has(entry)) continue;
		seen.add(entry);
		unique.push(entry);
	}
	return unique.length > MAX_SEEN_IDS ? unique.slice(-MAX_SEEN_IDS) : unique;
}

/** Returns eligible things in `rows` that have not yet been auto-opened (`seen`). */
export function selectThingsToOpen(rows: readonly CandidateRow[], seen: readonly string[]): readonly ThingId[] {
	const already = new Set(seen);
	const out: ThingId[] = [];
	for (const row of rows) {
		if (row.fixed || row.hidden || !row.letIn || !row.available || row.blocked !== null) continue;
		if (!AUTO_OPEN_KINDS.has(row.kind)) continue;
		if (already.has(row.thing)) continue;
		already.add(row.thing);
		out.push(row.thing);
	}
	return out;
}

/** Appends `opened` to `seen`, preserving uniqueness and capping at `MAX_SEEN_IDS`. */
export function mergeSeenIds(seen: readonly string[], opened: readonly ThingId[]): readonly string[] {
	if (opened.length === 0) return seen;
	const merged = [...seen];
	const existing = new Set(seen);
	for (const id of opened) {
		if (existing.has(id)) continue;
		existing.add(id);
		merged.push(id);
	}
	return merged.length > MAX_SEEN_IDS ? merged.slice(-MAX_SEEN_IDS) : merged;
}
