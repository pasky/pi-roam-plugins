import assert from "node:assert/strict";
import test from "node:test";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { elapsedText, partTexts, type RowName, TimeBook, tookText } from "../time-book.ts";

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
	book.add([
		entry(
			1,
			answer(
				1000,
				500,
				{ type: "thinking", thinking: "hm" },
				{ type: "text", text: "so" },
				{ type: "toolCall", id: "call|1" },
			),
		),
	]);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1500 });
	book.started("call|1", 1600);
	book.started("call|1", 9999);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1600 });
	book.add([entry(2, { role: "toolResult", toolCallId: "call|1", timestamp: 5000, durationMs: 3300 })]);
	assert.deepEqual(book.of(row("s:call|1")), { at: 1700, tookMs: 3300 });
	assert.deepEqual(book.of(row("act:e:9", "run:call|1")), { at: 1700, tookMs: 3300 });
});

test("a thought stands at its message's start, and so does the text after it", () => {
	const book = new TimeBook();
	book.add([
		entry(1, answer(1000, 500, { type: "thinking", thinking: "hm" }, { type: "text", text: "so" })),
		entry(2, answer(3000, 500)),
	]);
	assert.deepEqual(book.of(row("th:1")), { at: 1000 });
	assert.deepEqual(book.of(row("a:1000", "entry:1")), { at: 1000 });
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

const think = { type: "thinking", thinking: "hm" };
const call = (id: string) => ({ type: "toolCall", id });
const result = (id: number, toolCallId: string, timestamp: number, durationMs?: number) =>
	entry(id, { role: "toolResult", toolCallId, timestamp, durationMs });

test("a line's total covers all its steps, and its parts add up to it", () => {
	const book = new TimeBook();
	book.add([
		entry(1, { role: "user", timestamp: 0 }),
		entry(2, answer(0, 20_000, think, call("test"))),
		result(3, "test", 80_000, 60_000),
		entry(4, answer(80_000, 14_000, think, call("commit"))),
		result(5, "commit", 106_000, 12_000),
	]);
	assert.deepEqual(book.blockOf(row("act:e:1", "run:commit")), {
		cut: false,
		open: [],
		at: 0,
		total: { ms: 106_000, tools: 72_000, model: 34_000, other: 0 },
	});
	// A result shown in between makes two lines of it.
	assert.equal(book.blockOf(row("act:e:1", "run:test"))?.total?.ms, 80_000);
	assert.equal(book.blockOf(row("act:r:test", "run:commit"))?.total?.ms, 26_000);
	assert.deepEqual(partTexts(106_000, [34_000, 72_000, 0]), ["34s", "1m 12s", "0s"]);
	assert.deepEqual(partTexts(20_000, [9_600, 9_600, 800]), ["10s", "9s", "1s"]);
});

test("overlapping calls count once; a message's time counts on one line only; a call never run on none", () => {
	const book = new TimeBook();
	book.add([
		entry(1, { role: "user", timestamp: 0 }),
		entry(2, answer(0, 5000, think, { type: "text", text: "so" }, call("a"), call("b"), call("never"))),
		result(3, "a", 65_000, 60_000),
		result(4, "b", 75_000, 60_000),
		result(5, "never", 75_000),
	]);
	assert.equal(book.blockOf(row("act:e:1", "run:t:0"))?.total?.ms, 5000);
	assert.deepEqual(book.blockOf(row("act:a:0", "run:never")), {
		cut: false,
		open: [],
		at: 5000,
		total: { ms: 70_000, tools: 70_000, model: 0, other: 0 },
	});
});

test("a line whose first steps aren't loaded has no total, and asks for them", () => {
	const book = new TimeBook();
	book.add([entry(7, answer(0, 1000, think, call("a"))), result(8, "a", 3000, 2000)]);
	const line = row("act:e:1", "run:a");
	assert.equal(book.blockOf(line)?.total, undefined);
	assert.deepEqual(book.missing([line], new Set()), { maxEntry: 7, order: "descending" });
});

test("a line ends at a failed message and at a gap, and knows its calls still going", () => {
	const book = new TimeBook();
	book.add([
		entry(1, { role: "user", timestamp: 0 }),
		entry(2, answer(0, 1000, think)),
		entry(3, answer(50_000, 2000, think, call("slow"), call("fast"))),
		result(4, "fast", 53_000, 1000),
	]);
	const { total, open } = book.blockOf(row("act:fail:2", "run:fast"))!;
	assert.deepEqual([total?.ms, open], [3000, ["slow"]]);
	assert.equal(book.blockOf(row("act:gap:2", "run:fast"))?.total, undefined);
});

test("a running call not seen to start has no time if it may have waited for another", () => {
	const book = new TimeBook();
	book.add([entry(1, answer(0, 1000, call("a"), call("b")))]);
	assert.equal(book.startOf("b"), 1000);
	book.add([result(2, "a", 60_000, 59_000)]);
	assert.equal(book.startOf("b"), undefined);
});

test("durations read short", () => {
	assert.deepEqual([85, 3290, 42_900, 185_000, 3_720_000].map(tookText), ["85ms", "3.2s", "42s", "3m 05s", "62m 00s"]);
	assert.equal(elapsedText(-20), "0s");
});
