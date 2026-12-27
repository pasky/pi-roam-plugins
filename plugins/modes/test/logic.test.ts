// Unit tests for pure mode matching, cycling, lookup, sanitization, and prompt formatting.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { ModeEntry } from "../contract.ts";
import {
	effectiveThinking,
	findModeByName,
	formatModeModel,
	formatModesPrompt,
	isInCycle,
	matchActiveMode,
	nextCycleMode,
	sanitizeModes,
	upsertMode,
} from "../logic.ts";

const P_CODEX = "prov-codex" as ProviderId;
const P_RADIUS = "prov-radius" as ProviderId;

const MODELS: readonly ProviderRows[] = [
	{
		provider: P_CODEX,
		name: "OpenAI Codex",
		providerName: "OpenAI Codex",
		models: [
			{
				model: "gpt-6.3-astra" as ModelId,
				name: "GPT-6.3 Astra",
				reasoning: true,
				thinkingLevels: ["low", "medium", "high"],
				contextWindow: 400_000,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			},
			{
				model: "gpt-plain" as ModelId,
				name: "GPT Plain",
				reasoning: false,
				thinkingLevels: ["off"],
				contextWindow: 128_000,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			},
		],
	},
	{
		provider: P_RADIUS,
		name: "Radius",
		providerName: "Radius",
		models: [
			{
				model: "claude-opus-5-6" as ModelId,
				name: "Claude Opus 5.6",
				reasoning: true,
				thinkingLevels: ["minimal", "low", "medium", "high", "xhigh", "max"],
				contextWindow: 200_000,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			},
		],
	},
];

const SAMPLE_MODES: readonly ModeEntry[] = [
	{
		name: "smart",
		model: { provider: P_RADIUS, model: "claude-opus-5-6" as ModelId, thinking: "low" },
		color: "mint",
		cycle: true,
	},
	{
		name: "deep",
		model: { provider: P_CODEX, model: "gpt-6.3-astra" as ModelId, thinking: "high" },
		color: "blue",
		cycle: true,
	},
	{
		name: "oracle",
		model: { provider: P_RADIUS, model: "claude-opus-5-6" as ModelId, thinking: "xhigh" },
		color: "violet",
		cycle: false,
	},
];

describe("modes logic", () => {
	it("matches active mode exactly and respects clamped thinking levels", () => {
		const exact = matchActiveMode(
			SAMPLE_MODES,
			{ provider: P_RADIUS, model: "claude-opus-5-6" as ModelId, thinking: "low" },
			MODELS,
		);
		assert.equal(exact?.name, "smart");

		// xhigh on gpt-6.3-astra clamps to high (its highest supported level)
		assert.equal(
			effectiveThinking({ provider: P_CODEX, model: "gpt-6.3-astra" as ModelId, thinking: "xhigh" }, MODELS),
			"high",
		);
		const clamped = matchActiveMode(
			SAMPLE_MODES,
			{ provider: P_CODEX, model: "gpt-6.3-astra" as ModelId, thinking: "xhigh" },
			MODELS,
		);
		assert.equal(clamped?.name, "deep");

		// Unmatched choice yields undefined ("custom")
		const custom = matchActiveMode(
			SAMPLE_MODES,
			{ provider: P_RADIUS, model: "claude-opus-5-6" as ModelId, thinking: "medium" },
			MODELS,
		);
		assert.equal(custom, undefined);
	});

	it("cycles only through modes with cycle !== false and wraps around", () => {
		assert.equal(isInCycle(SAMPLE_MODES[0]!), true);
		assert.equal(isInCycle(SAMPLE_MODES[2]!), false);

		// From smart -> deep
		assert.equal(nextCycleMode(SAMPLE_MODES, SAMPLE_MODES[0]!.model, MODELS)?.name, "deep");
		// From deep -> wraps back to smart (skipping oracle)
		assert.equal(nextCycleMode(SAMPLE_MODES, SAMPLE_MODES[1]!.model, MODELS)?.name, "smart");
		// From non-cycle mode (oracle) -> first cycle mode (smart)
		assert.equal(nextCycleMode(SAMPLE_MODES, SAMPLE_MODES[2]!.model, MODELS)?.name, "smart");
		// From custom/null -> first cycle mode (smart)
		assert.equal(nextCycleMode(SAMPLE_MODES, null, MODELS)?.name, "smart");
		// No cycle modes -> undefined
		assert.equal(nextCycleMode([SAMPLE_MODES[2]!], null, MODELS), undefined);
	});

	it("finds modes case-insensitively and upserts in place", () => {
		assert.equal(findModeByName(SAMPLE_MODES, "DEEP")?.name, "deep");
		assert.equal(findModeByName(SAMPLE_MODES, "  oracle ")?.name, "oracle");
		assert.equal(findModeByName(SAMPLE_MODES, "missing"), undefined);

		const updated = upsertMode(SAMPLE_MODES, {
			name: "DEEP",
			model: { provider: P_CODEX, model: "gpt-6.3-astra" as ModelId, thinking: "medium" },
			color: "amber",
			cycle: true,
		});
		assert.equal(updated.length, 3);
		assert.equal(updated[1]?.name, "DEEP");
		assert.equal(updated[1]?.model.thinking, "medium");

		const appended = upsertMode(SAMPLE_MODES, {
			name: "chore",
			model: { provider: P_CODEX, model: "gpt-6.3-astra" as ModelId, thinking: "low" },
		});
		assert.equal(appended.length, 4);
		assert.equal(appended[3]?.name, "chore");
	});

	it("sanitizes empty names and deduplicates case-insensitively", () => {
		const cleaned = sanitizeModes([
			{ name: "  ", model: SAMPLE_MODES[0]!.model },
			{ name: " smart ", model: SAMPLE_MODES[0]!.model, color: "mint" },
			{ name: "SMART", model: SAMPLE_MODES[1]!.model, color: "blue" },
		]);
		assert.equal(cleaned.length, 1);
		assert.equal(cleaned[0]?.name, "smart");
		assert.equal(cleaned[0]?.color, "mint");
	});

	it("formats model labels and compact prompt section", () => {
		assert.equal(formatModeModel(SAMPLE_MODES[0]!.model, MODELS), "Claude Opus 5.6 · low");
		assert.equal(
			formatModeModel({ provider: P_CODEX, model: "gpt-plain" as ModelId, thinking: "high" }, MODELS),
			"GPT Plain",
		);
		assert.equal(formatModesPrompt([]), undefined);
		const prompt = formatModesPrompt(SAMPLE_MODES)!;
		assert.match(prompt, /smart \(claude-opus-5-6, low\)/);
		assert.match(prompt, /pasky__modes__modes__get/);
		// Never leaks raw provider UUIDs into prompt
		assert.doesNotMatch(prompt, /prov-codex|prov-radius/);
	});
});
