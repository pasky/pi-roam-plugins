import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { composeReviewPrompt, parseReviewArgs, report, reviewer, reviewRange } from "../review.ts";

const model = (id: string, thinking: ModelChoice["thinking"] = "high"): ModelChoice => ({
	provider: "provider" as ProviderId,
	model: id as ModelId,
	thinking,
});
const deep = model("custom-deep");
const smart = model("claude-opus-5-6", "low");
const modes = [
	{ name: "deep", model: deep },
	{ name: "smart", model: smart },
];

it("understands the command page and appends focus without dropping or weakening the baseline", () => {
	assert.equal(reviewRange(parseReviewArgs("")?.since), "HEAD~1..HEAD");
	assert.equal(parseReviewArgs("-mode deep")?.since, "HEAD~1");
	assert.equal(parseReviewArgs("-mode"), undefined);
	const args = parseReviewArgs("-mode smart origin/main...branch focus on concurrency");
	assert.deepEqual(args, { mode: "smart", since: "origin/main...branch", prompt: "focus on concurrency" });
	const range = reviewRange(args.since);
	assert.equal(range, "origin/main...branch");
	assert.equal(reviewRange("main..branch"), "main..branch");
	const augmented = composeReviewPrompt(range, args.prompt);
	assert.ok(augmented.startsWith(composeReviewPrompt(range)));
	assert.match(augmented, /must not weaken or replace.*focus on concurrency$/);
});

it("switches from a matching custom deep preset or Astra to smart; explicit selection wins", () => {
	assert.equal(reviewer(smart, modes, []).mode, "deep");
	assert.equal(reviewer(deep, modes, []).mode, "smart");
	assert.equal(reviewer({ ...deep, thinking: "off" }, modes, []).mode, "deep");
	assert.equal(reviewer(model("gpt-6.3-astra", "off"), modes, []).mode, "smart");
	assert.equal(reviewer(model("gpt-6.2-sol", "medium"), modes, []).mode, "smart");
	assert.equal(reviewer(model("gpt-6-luna", "high"), modes, []).mode, "smart");
	assert.deepEqual(reviewer(deep, modes, [], "DEEP"), { mode: "deep", model: deep });
	assert.throws(() => reviewer(deep, modes, [], "nope"), /Unknown review mode/);
});

it("scans available models without presets and does not invent a mode label", () => {
	const astra = model("gpt-6.3-astra");
	const catalogue = [model("gpt-mini"), model("claude-haiku"), astra, smart];
	assert.deepEqual(reviewer(smart, [], catalogue), { model: astra });
	assert.deepEqual(reviewer(astra, [], catalogue), { model: smart });
	assert.deepEqual(reviewer(smart, [], []), { model: smart });
	assert.throws(() => reviewer(smart, [], [], "deep"), /No reviewer available/);
});

it("escapes the review header and retains partial output on failure", () => {
	const text = report(
		{ reviewer: { model: deep, mode: 'x"y' }, range: "branch..HEAD", log: "commit", prompt: "review", task: "" },
		"partial finding",
		"stopped",
	);
	assert.match(text, /mode="x&quot;y"/);
	assert.match(text, /status="incomplete"/);
	assert.match(text, /did NOT finish: stopped/);
	assert.match(text, /Review \(partial\):\npartial finding/);
});
