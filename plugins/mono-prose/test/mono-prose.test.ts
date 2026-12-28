import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	MonoAntialiased,
	MonoColumnWidth,
	MonoDarkCanvas,
	MonoHeadingStyle,
	MonoPhosphorGlow,
	MonoProseEnabled,
	MonoWideBlocks,
} from "../contract.ts";
import { cellMinWidthPx } from "../wide-tables.ts";

test("mono prose preferences default to the chosen dark-mode recipe", () => {
	assert.equal(MonoProseEnabled.name, "pasky.mono-prose.enabled");
	assert.equal(MonoProseEnabled.default, "on");

	assert.equal(MonoHeadingStyle.name, "pasky.mono-prose.heading-style");
	assert.equal(MonoHeadingStyle.default, "muted-hash-rule");

	assert.equal(MonoPhosphorGlow.name, "pasky.mono-prose.phosphor-glow");
	assert.equal(MonoPhosphorGlow.default, "on");

	assert.equal(MonoDarkCanvas.name, "pasky.mono-prose.dark-canvas");
	assert.equal(MonoDarkCanvas.default, "on");

	assert.equal(MonoAntialiased.name, "pasky.mono-prose.antialiased");
	assert.equal(MonoAntialiased.default, "on");

	assert.equal(MonoWideBlocks.name, "pasky.mono-prose.wide-blocks");
	assert.equal(MonoWideBlocks.default, "on");

	assert.equal(MonoColumnWidth.name, "pasky.mono-prose.column-width");
	assert.equal(MonoColumnWidth.default, "wikipedia");
});

test("mono-prose.css covers light mode, explicit/system dark mode, wide blocks, column width, and avoids UI islands", () => {
	const css = readFileSync(new URL("../mono-prose.css", import.meta.url), "utf8");
	assert.match(css, /--semantic-color-background-canvas:\s*oklch\(98\.6% 0\.005 85\);/);
	assert.match(css, /:root\[data-pasky-mono-column="wikipedia"\]/);
	assert.match(css, /--semantic-dimension-size-max-width-content-medium:\s*60rem;/);
	assert.match(css, /--semantic-dimension-size-max-width-text:\s*60rem;/);
	assert.match(css, /:root\[data-pasky-mono-column="wide"\]/);
	assert.match(css, /--semantic-dimension-size-max-width-content-medium:\s*70rem;/);
	assert.match(css, /--semantic-dimension-size-max-width-text:\s*70rem;/);
	assert.match(css, /--pasky-mono-bold-color:\s*oklch\(31% 0\.06 158\.68\);/);
	assert.match(css, /:root\[data-color-scheme="dark"\]\[data-pasky-mono-aa="on"\]/);
	assert.match(css, /-webkit-font-smoothing: antialiased;/);
	assert.match(css, /:root\[data-color-scheme="dark"\]\[data-pasky-mono-prose="on"\]/);
	assert.match(css, /@media \(prefers-color-scheme: dark\)/);
	assert.match(css, /\[data-transcript-markdown\]/);
	assert.match(css, /strong:not\(\[data-text-context="ui"\] \*\)/);
	assert.match(css, /content: "## "/);
	assert.match(css, /:root\[data-pasky-mono-wide="on"\]/);
	assert.match(css, /content-visibility: visible;/);
	assert.match(css, /\[data-transcript-markdown\] > div > div > table/);
	assert.match(css, /inline-size: max-content;/);
	assert.match(css, /--pasky-col-cap: clamp\(34ch, 25cqi, 50ch\);/);
	assert.match(css, /max-inline-size: max\(var\(--pasky-col-cap\), var\(--pasky-cell-min, 0px\)\);/);
	assert.match(css, /\[data-code-snippet\]/);
});

test("cellMinWidthPx rescues overflowing cells for content-box and border-box without false positives", () => {
	// Hidden or non-overflowing (including 1px subpixel tolerance) cells need no override.
	assert.equal(
		cellMinWidthPx({
			scrollWidth: 600,
			clientWidth: 0,
			offsetWidth: 0,
			paddingInlineStart: 12,
			paddingInlineEnd: 12,
			boxSizing: "content-box",
		}),
		null,
	);
	assert.equal(
		cellMinWidthPx({
			scrollWidth: 401,
			clientWidth: 400,
			offsetWidth: 400,
			paddingInlineStart: 12,
			paddingInlineEnd: 12,
			boxSizing: "content-box",
		}),
		null,
	);

	// Content-box cell with 600px unbreakable content + 24px start padding -> scrollWidth = 624 -> needs 600px.
	assert.equal(
		cellMinWidthPx({
			scrollWidth: 624,
			clientWidth: 400,
			offsetWidth: 401,
			paddingInlineStart: 24,
			paddingInlineEnd: 24,
			boxSizing: "content-box",
		}),
		600,
	);

	// Border-box cell with 600px unbreakable content + 24px padding each side + 2px border -> needs 650px.
	assert.equal(
		cellMinWidthPx({
			scrollWidth: 624,
			clientWidth: 400,
			offsetWidth: 402,
			paddingInlineStart: 24,
			paddingInlineEnd: 24,
			boxSizing: "border-box",
		}),
		650,
	);
});
