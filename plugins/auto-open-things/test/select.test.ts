import assert from "node:assert/strict";
import test from "node:test";
import type { KindName, ThingId } from "@earendil-works/pi-roam/v1";
import { type CandidateRow, MAX_SEEN_IDS, mergeSeenIds, parseSeenIds, selectThingsToOpen } from "../select.ts";

function row(overrides: Partial<Omit<CandidateRow, "thing" | "kind">> & { thing: string; kind: string }): CandidateRow {
	return {
		fixed: false,
		hidden: false,
		letIn: true,
		available: true,
		blocked: null,
		...overrides,
		thing: overrides.thing as ThingId,
		kind: overrides.kind as KindName,
	};
}

test("selectThingsToOpen picks unseen widgets, boards, and documents and skips ineligible rows", () => {
	const rows: CandidateRow[] = [
		row({ thing: "w1", kind: "pi.html-widgets.widget" }),
		row({ thing: "b1", kind: "pi.canvas.board" }),
		row({ thing: "d1", kind: "pi.markdown-documents.document" }),
		row({ thing: "a1", kind: "pi.sessions.agent" }),
		row({ thing: "w-seen", kind: "pi.html-widgets.widget" }),
		row({ thing: "w-fixed", kind: "pi.html-widgets.widget", fixed: true }),
		row({ thing: "w-hidden", kind: "pi.html-widgets.widget", hidden: true }),
		row({ thing: "w-denied", kind: "pi.html-widgets.widget", letIn: false }),
		row({ thing: "w-unavail", kind: "pi.html-widgets.widget", available: false }),
		row({ thing: "w-blocked", kind: "pi.html-widgets.widget", blocked: { reason: "gone" } }),
	];
	assert.deepEqual(selectThingsToOpen(rows, ["w-seen"]), ["w1", "b1", "d1"]);
});

test("parseSeenIds validates, deduplicates, and caps stored arrays", () => {
	assert.equal(parseSeenIds(null), undefined);
	assert.equal(parseSeenIds("not-an-array"), undefined);
	assert.equal(parseSeenIds(["ok", 123]), undefined);
	assert.equal(parseSeenIds([""]), undefined);
	assert.deepEqual(parseSeenIds(["a", "b", "a", "c"]), ["a", "b", "c"]);

	const many = Array.from({ length: MAX_SEEN_IDS + 20 }, (_, i) => `t-${i}`);
	const parsed = parseSeenIds(many);
	assert.equal(parsed?.length, MAX_SEEN_IDS);
	assert.equal(parsed?.[0], "t-20");
	assert.equal(parsed?.at(-1), `t-${MAX_SEEN_IDS + 19}`);
});

test("mergeSeenIds appends new unique IDs and caps at MAX_SEEN_IDS", () => {
	const existing = ["a", "b"];
	assert.equal(mergeSeenIds(existing, []), existing);
	assert.deepEqual(mergeSeenIds(existing, ["b", "c", "c", "d"] as ThingId[]), ["a", "b", "c", "d"]);

	const base = Array.from({ length: MAX_SEEN_IDS }, (_, i) => `old-${i}`);
	const merged = mergeSeenIds(base, ["new-1", "new-2"] as ThingId[]);
	assert.equal(merged.length, MAX_SEEN_IDS);
	assert.equal(merged[0], "old-2");
	assert.equal(merged.at(-1), "new-2");
});
