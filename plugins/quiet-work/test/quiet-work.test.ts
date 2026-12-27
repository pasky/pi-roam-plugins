import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeTickGeometry } from "../edge-tick.ts";

test("computeTickGeometry hides the tick when transcript does not meaningfully scroll", () => {
	assert.deepEqual(
		computeTickGeometry({
			scrollHeight: 620,
			clientHeight: 600,
			railHeight: 588,
			answerOffsetTop: 400,
			answerHeight: 150,
		}),
		{ visible: false, topPx: 0, heightPx: 0 },
	);
	assert.deepEqual(
		computeTickGeometry({
			scrollHeight: 2000,
			clientHeight: 600,
			railHeight: 0,
			answerOffsetTop: 1500,
			answerHeight: 200,
		}),
		{ visible: false, topPx: 0, heightPx: 0 },
	);
});

test("computeTickGeometry maps final answer span proportionally and enforces minimum clickable height", () => {
	const tall = computeTickGeometry({
		scrollHeight: 4000,
		clientHeight: 800,
		railHeight: 800,
		answerOffsetTop: 3000,
		answerHeight: 800,
	});
	assert.equal(tall.visible, true);
	assert.equal(tall.topPx, 600);
	assert.equal(tall.heightPx, 160);

	// A tiny 2-line answer near the very bottom gets clamped to minimum height without overflowing the rail.
	const tinyAtBottom = computeTickGeometry({
		scrollHeight: 10000,
		clientHeight: 800,
		railHeight: 800,
		answerOffsetTop: 9970,
		answerHeight: 30,
	});
	assert.equal(tinyAtBottom.visible, true);
	assert.equal(tinyAtBottom.heightPx, 10);
	assert.equal(tinyAtBottom.topPx, 790);
});

test("quiet-work.css never recesses intermediate or final assistant answers", () => {
	const css = readFileSync(new URL("../quiet-work.css", import.meta.url), "utf8");
	assert.doesNotMatch(css, /\[data-transcript-answer="note"\]/);
	assert.match(css, /:not\(:has\(\[data-transcript-working\]\)\)/);
	assert.match(css, /\[data-pasky-edge-tick-rail\]/);
	assert.match(css, /pointer-events:\s*none;/);
});
