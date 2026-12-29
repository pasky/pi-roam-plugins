import assert from "node:assert/strict";
import test from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { elapsedText, type RowName, TimeBook, tookText } from "../time-book.ts";

const entry = (id: number, message?: object) =>
	({ id, kind: "x", ...(message === undefined ? {} : { model: [message] }) }) as unknown as EntryRecord;
const answer = (timestamp: number, durationMs: number, ...content: object[]) => ({
	role: "assistant",
	timestamp,
	durationMs,
	content,
});
const row = (key: string, anchor = key): RowName => ({ key, anchor });

test("a call starts when its answer is complete, then when seen, then as its result measured it", () => {
	const book = new TimeBook();
	book.add([entry(1, answer(1000, 500, { type: "thinking" }, { type: "text" }, { type: "toolCall", id: "call|1" }))]);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1500 });
	book.started("call|1", 1600);
	book.started("call|1", 9999);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1600 });
	book.add([entry(2, { role: "toolResult", toolCallId: "call|1", timestamp: 5000, durationMs: 3300 })]);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1700, tookMs: 3300 });
	assert.deepEqual(book.of(row("act:e:9", "run:call|1")), { at: 1700, tookMs: 3300 });
});

test("a thought stands at its message's start, the text after it at the end; one still streaming at its start", () => {
	const book = new TimeBook();
	book.add([entry(1, answer(1000, 500, { type: "thinking" }, { type: "text" })), entry(2, answer(3000, 500))]);
	assert.deepEqual(book.of(row("th:1")), { at: 1000 });
	assert.deepEqual(book.of(row("a:1000", "entry:1")), { at: 1500 });
	assert.deepEqual(book.of(row("a:3000", "entry:2")), { at: 3000 });
	assert.deepEqual(book.of(row("a:7000")), { at: 7000 });
	assert.deepEqual(book.of(row("act:e:9", "run:t:1000")), { at: 1000 });
});

test("a row without a time asks for nothing; pages of rows never seen follow the nearest known entry", () => {
	const book = new TimeBook();
	book.add([entry(50), entry(51, answer(1000, 0, { type: "toolCall", id: "known" }))]);
	assert.equal(book.missing([row("edge"), row("e:50"), row("r:x"), row("s:known")], new Set()), undefined);
	const rows = [row("edge"), row("s:old"), row("s:known"), row("s:later")];
	assert.deepEqual(book.missing(rows, new Set()), { maxEntry: 51, order: "descending" });
	assert.deepEqual(book.missing(rows, new Set(["-51"])), { minEntry: 51, order: "ascending" });
	assert.equal(book.missing(rows, new Set(["-51", "51-"])), undefined);
});

test("a step counts from its own start: the shown call's, else a running one's, the writing's, the last end", () => {
	const book = new TimeBook();
	const calls = [
		{ type: "toolCall", id: "one" },
		{ type: "toolCall", id: "two" },
	];
	book.add([entry(1, { role: "user", timestamp: 1000 }), entry(2, answer(2000, 500, ...calls))]);
	book.started("one", 2600);
	book.started("two", 4000);
	assert.equal(book.stepStart("two", new Set(["one", "two"]), undefined), 4000);
	assert.equal(book.stepStart("two", new Set(["one"]), undefined), 2600);
	assert.equal(book.stepStart("two", new Set(), 9000), 9000);
	assert.equal(book.stepStart("two", new Set(), undefined), 2500);
});

test("durations read short", () => {
	assert.deepEqual([85, 3290, 42_900, 185_000, 3_720_000].map(tookText), ["85ms", "3.2s", "42s", "3m 05s", "1h 02m"]);
	assert.equal(elapsedText(-20), "0s");
});
