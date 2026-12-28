import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	MonoAntialiased,
	MonoDarkCanvas,
	MonoHeadingStyle,
	MonoPhosphorGlow,
	MonoProseEnabled,
	MonoWideBlocks,
} from "../contract.ts";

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
});

test("mono-prose.css covers light mode, explicit/system dark mode, wide blocks, and avoids UI islands", () => {
	const css = readFileSync(new URL("../mono-prose.css", import.meta.url), "utf8");
	assert.match(css, /--semantic-color-background-canvas:\s*oklch\(98\.6% 0\.005 85\);/);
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
	assert.match(css, /\[data-code-snippet\]/);
});
