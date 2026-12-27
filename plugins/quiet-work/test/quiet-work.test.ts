import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { computeTickGeometry } from "../edge-tick.ts";

test("computeTickGeometry hides ticks when transcript does not meaningfully scroll", () => {
	assert.deepEqual(
		computeTickGeometry({
			scrollHeight: 620,
			clientHeight: 600,
			railHeight: 588,
			itemOffsetTop: 400,
			itemHeight: 150,
		}),
		{ visible: false, topPx: 0, heightPx: 0 },
	);
	assert.deepEqual(
		computeTickGeometry({
			scrollHeight: 2000,
			clientHeight: 600,
			railHeight: 0,
			itemOffsetTop: 1500,
			itemHeight: 200,
		}),
		{ visible: false, topPx: 0, heightPx: 0 },
	);
});

test("computeTickGeometry maps answer spans proportionally, enforces minimum height, and keeps user ticks compact", () => {
	const tall = computeTickGeometry({
		kind: "final",
		scrollHeight: 4000,
		clientHeight: 800,
		railHeight: 800,
		itemOffsetTop: 3000,
		itemHeight: 800,
	});
	assert.equal(tall.visible, true);
	assert.equal(tall.topPx, 600);
	assert.equal(tall.heightPx, 160);

	// Tiny 2-line answer near the bottom gets clamped to minimum height without overflowing the rail.
	const tinyAtBottom = computeTickGeometry({
		kind: "note",
		scrollHeight: 10000,
		clientHeight: 800,
		railHeight: 800,
		itemOffsetTop: 9970,
		itemHeight: 30,
	});
	assert.equal(tinyAtBottom.visible, true);
	assert.equal(tinyAtBottom.heightPx, 6);
	assert.equal(tinyAtBottom.topPx, 794);

	// User message ticks stay fixed-height landmarks regardless of bubble height.
	const userTick = computeTickGeometry({
		kind: "user",
		scrollHeight: 4000,
		clientHeight: 800,
		railHeight: 800,
		itemOffsetTop: 1000,
		itemHeight: 400,
	});
	assert.equal(userTick.visible, true);
	assert.equal(userTick.topPx, 200);
	assert.equal(userTick.heightPx, 3);
});

test("quiet-work.css drops open Thought bar, flattens CodeSnippet inside inline-calls, and never recesses answers", () => {
	const css = readFileSync(new URL("../quiet-work.css", import.meta.url), "utf8");
	assert.doesNotMatch(css, /\[data-transcript-answer="note"\]/);
	assert.match(css, /\[data-transcript-thought-row\]\[aria-expanded="true"\]/);
	assert.match(css, /--semantic-color-background-fill-secondary:\s*var\(--semantic-color-background-surface\)/);
	assert.match(css, /\[data-pasky-edge-tick="final"\]/);
	assert.match(css, /\[data-pasky-edge-tick="note"\]/);
	assert.match(css, /\[data-pasky-edge-tick="user"\]/);
	// CSS Selectors Level 4 forbids nested :has() — guard against regressing the fused step-header selector.
	assert.doesNotMatch(css, /:has\([^)]*:has\(/);
});
