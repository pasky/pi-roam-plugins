// Unit tests for pasky.compaction matching, sanitization, and context-window safety guards.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_COMPACTION_CONFIG } from "../contract.ts";
import { type OfferedProvider, resolveCompactionSettings, ruleMatches, slugifyProvider } from "../logic.ts";

const CODEX_ID = "01a2b345-1691-71fe-8c62-453759e0135b";
const RADIUS_ID = "4d9df1c0-a830-5acb-9763-f65e541ce7a3";

const PROVIDERS: OfferedProvider[] = [
	{
		provider: CODEX_ID,
		name: "OpenAI Codex",
		providerName: "OpenAI Codex",
		models: [
			{ model: "gpt-6.3-astra", contextWindow: 1_050_000 },
			{ model: "gpt-6-luna", contextWindow: 272_000 },
		],
	},
	{
		provider: RADIUS_ID,
		name: "Radius",
		providerName: "Radius",
		models: [
			{ model: "gpt-6.3-astra", contextWindow: 272_000 },
			{ model: "claude-opus-5-6", contextWindow: 1_000_000 },
		],
	},
];

it("slugifies provider names and matches provider-slug, UUID, bare model, and wildcards", () => {
	assert.equal(slugifyProvider("OpenAI Codex"), "openai-codex");
	assert.equal(
		ruleMatches("openai-codex/gpt-6.3-astra", CODEX_ID, "OpenAI Codex", "OpenAI Codex", "gpt-6.3-astra"),
		true,
	);
	assert.equal(
		ruleMatches(`${CODEX_ID}/gpt-6.3-astra`, CODEX_ID, "OpenAI Codex", "OpenAI Codex", "gpt-6.3-astra"),
		true,
	);
	assert.equal(ruleMatches("gpt-6.3-astra", RADIUS_ID, "Radius", "Radius", "gpt-6.3-astra"), true);
	assert.equal(ruleMatches("openai-codex/gpt-6.*", CODEX_ID, "OpenAI Codex", "OpenAI Codex", "gpt-6.3-astra"), true);
	assert.equal(ruleMatches("openai-codex/gpt-6.3-astra", RADIUS_ID, "Radius", "Radius", "gpt-6.3-astra"), false);
});

it("resolves default 550k reserve on 1.05M OpenAI Codex gpt-6.3-astra and ignores Radius", () => {
	const resolved = resolveCompactionSettings(DEFAULT_COMPACTION_CONFIG, PROVIDERS);
	assert.deepEqual(resolved.settings, {
		modelOverrides: {
			[`${CODEX_ID}/gpt-6.3-astra`]: { reserveTokens: 550_000 },
		},
	});
	assert.equal(resolved.notes.length, 1);
	assert.equal(resolved.notes[0]?.skippedReserveReason, undefined);
});

it("safely skips reserveTokens when a matched model contextWindow is too small", () => {
	const resolved = resolveCompactionSettings(
		{
			rules: [{ match: "gpt-6.3-astra", reserveTokens: 550_000, keepRecentTokens: 25_000 }],
		},
		PROVIDERS,
	);
	assert.deepEqual(resolved.settings, {
		modelOverrides: {
			[`${CODEX_ID}/gpt-6.3-astra`]: { reserveTokens: 550_000, keepRecentTokens: 25_000 },
			// Radius 272k model drops reserveTokens (would be negative!) while preserving keepRecentTokens
			[`${RADIUS_ID}/gpt-6.3-astra`]: { keepRecentTokens: 25_000 },
		},
	});
	const radiusNote = resolved.notes.find((n) => n.key === `${RADIUS_ID}/gpt-6.3-astra`);
	assert.ok(radiusNote?.skippedReserveReason !== undefined);
});

it("drops a model override entirely if only reserveTokens was set and window is too small", () => {
	const resolved = resolveCompactionSettings(
		{ rules: [{ match: "radius/gpt-6.3-astra", reserveTokens: 550_000 }] },
		PROVIDERS,
	);
	assert.equal(resolved.settings, undefined);
	assert.equal(resolved.notes.length, 1);
	assert.ok(resolved.notes[0]?.skippedReserveReason !== undefined);
});

it("never gives a model the policy's reserve when its window cannot hold it", () => {
	const { settings } = resolveCompactionSettings({ reserveTokens: 550_000, rules: [] }, PROVIDERS);
	assert.equal(settings?.modelOverrides?.[`${CODEX_ID}/gpt-6-luna`]?.reserveTokens, 16_384);
	assert.equal(settings?.modelOverrides?.[`${CODEX_ID}/gpt-6.3-astra`], undefined);
});
