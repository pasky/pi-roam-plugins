import assert from "node:assert/strict";
import test from "node:test";
import type { ModelId, ProviderId, ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { DEFAULT_SUMMARY_SETTINGS, EMPTY_SUMMARY_STATUS, ShowSummaryWidget } from "../contract.ts";
import {
	type AvailableProvider,
	buildConversationFromEntries,
	buildSummaryPrompt,
	candidateKey,
	estimateTokens,
	extractErrorCode,
	formatUsd,
	nameFromFirstMessage,
	sanitizeSummary,
	selectSummaryCandidates,
} from "../summarize.ts";

function provider(
	id: string,
	providerType: string,
	models: string[],
	opts?: { name?: string; providerName?: string; signedIn?: boolean },
): AvailableProvider {
	return {
		providerId: id as ProviderId,
		providerType: providerType as ProviderTypeId,
		name: opts?.name ?? providerType,
		providerName: opts?.providerName ?? providerType,
		signedIn: opts?.signedIn ?? true,
		models: models as ModelId[],
	};
}

test("contract defaults match Pi CLI defaults with manual-rename protection", () => {
	assert.equal(DEFAULT_SUMMARY_SETTINGS.enabled, true);
	assert.equal(DEFAULT_SUMMARY_SETTINGS.provider, "");
	assert.equal(DEFAULT_SUMMARY_SETTINGS.model, "");
	assert.equal(DEFAULT_SUMMARY_SETTINGS.debounceSeconds, 60);
	assert.equal(DEFAULT_SUMMARY_SETTINGS.maxTokens, 300);
	assert.equal(DEFAULT_SUMMARY_SETTINGS.resummarizeTokenThreshold, 40_000);
	assert.equal(DEFAULT_SUMMARY_SETTINGS.respectManualRename, true);
	assert.equal(EMPTY_SUMMARY_STATUS.llmCalls, 0);
	assert.equal(ShowSummaryWidget.name, "pasky.session-summary.show-widget");
	assert.equal(ShowSummaryWidget.default, "on");
});

test("selectSummaryCandidates prefers openai-codex/gpt-5.6-luna and skips codex for generic models", () => {
	const codex = provider("p-codex", "openai-codex", ["gpt-5.4-mini", "gpt-5.6-luna", "gpt-6-luna"]);
	const radius = provider("p-radius", "radius", ["claude-haiku-4-5", "gpt-5.6-luna", "gemini-3.8-flash"]);

	const auto = selectSummaryCandidates([radius, codex], { provider: "", model: "" });
	assert.equal(auto[0]?.displayName, "openai-codex/gpt-5.6-luna");
	assert.equal(auto[1]?.displayName, "openai-codex/gpt-6-luna");
	assert.equal(auto[2]?.displayName, "radius/gemini-3.8-flash");
	assert.equal(auto[3]?.displayName, "radius/claude-haiku-4-5");
	assert.equal(auto[4]?.displayName, "radius/gpt-5.6-luna");
	// Codex's generic gpt-5.4-mini must NEVER be auto-selected.
	assert.equal(
		auto.some((c) => c.providerId === "p-codex" && c.modelId === "gpt-5.4-mini"),
		false,
	);
});

test("selectSummaryCandidates skips rejected and signed-out providers and matches openrouter vendor suffixes", () => {
	const codex = provider("p-codex", "openai-codex", ["gpt-5.6-luna"]);
	const signedOutOpenai = provider("p-oai", "openai", ["gpt-5.4-nano"], { signedIn: false });
	const openrouter = provider("p-or", "openrouter", ["openai/gpt-5.4-nano", "anthropic/claude-haiku-4.5"]);

	const rejected = new Set([candidateKey("p-codex", "gpt-5.6-luna")]);
	const candidates = selectSummaryCandidates(
		[codex, signedOutOpenai, openrouter],
		{ provider: "", model: "" },
		rejected,
	);
	assert.equal(candidates[0]?.displayName, "openrouter/openai/gpt-5.4-nano");
	assert.equal(candidates[1]?.displayName, "openrouter/anthropic/claude-haiku-4.5");
});

test("selectSummaryCandidates honors explicit provider/model selectors by type, name, or provider/model syntax", () => {
	const codex = provider("p-codex", "openai-codex", ["gpt-5.6-luna"], { name: "OpenAI Codex" });
	const radius = provider("p-radius", "radius", ["claude-haiku-4-5"], { name: "Radius" });

	const byType = selectSummaryCandidates([codex, radius], { provider: "radius", model: "claude-haiku-4-5" });
	assert.equal(byType.length, 1);
	assert.equal(byType[0]?.providerId, "p-radius");
	assert.equal(byType[0]?.explicit, true);

	const byDisplayName = selectSummaryCandidates([codex, radius], { provider: "OpenAI Codex", model: "gpt-5.6-luna" });
	assert.equal(byDisplayName.length, 1);
	assert.equal(byDisplayName[0]?.providerId, "p-codex");

	const bySlash = selectSummaryCandidates([codex, radius], { provider: "", model: "radius/claude-haiku-4-5" });
	assert.equal(bySlash.length, 1);
	assert.equal(bySlash[0]?.providerId, "p-radius");
	assert.equal(bySlash[0]?.modelId, "claude-haiku-4-5");
});

test("buildConversationFromEntries extracts said user text, assistant text/tool calls, tool result byte counts, and compaction", () => {
	const entries = [
		{
			id: 1,
			kind: "pi.compaction",
			data: { summary: "Earlier work set up the plugin scaffold." },
			model: [],
		},
		{
			id: 2,
			kind: "pi.harness.input",
			data: {
				author: { kind: "person", person: "p1", name: "Pasky" },
				mentions: [{ type: "pi.files.file", subject: "f1", label: "naming.ts", at: 0, end: 9, blocks: 1 }],
			},
			model: [
				{
					role: "user",
					content: [
						{ type: "text", text: '<sender kind="person" name="Pasky"/>' },
						{ type: "text", text: "port pi-session-summary to pi-roam" },
						{ type: "text", text: "<mention>giant file dump...</mention>" },
					],
				},
			],
		},
		{
			id: 3,
			kind: "pi.assistant",
			model: [
				{
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "secret reasoning" },
						{ type: "text", text: "Inspecting the built-in sessions plugin." },
						{ type: "toolCall", id: "c1", name: "read", arguments: { path: "naming.ts" } },
					],
				},
			],
		},
		{
			id: 4,
			kind: "pi.toolResult",
			model: [
				{
					role: "toolResult",
					toolCallId: "c1",
					toolName: "read",
					content: [{ type: "text", text: "hello world" }],
				},
			],
		},
	] as unknown as EntryRecord[];

	const result = buildConversationFromEntries(entries);
	assert.equal(result.firstUserMessage, "port pi-session-summary to pi-roam");
	assert.equal(result.latestCompaction, "Earlier work set up the plugin scaffold.");
	assert.match(result.conversation, /\[compaction summary: Earlier work set up the plugin scaffold\.\]/);
	assert.match(result.conversation, /User: port pi-session-summary to pi-roam/);
	assert.doesNotMatch(result.conversation, /giant file dump/);
	assert.doesNotMatch(result.conversation, /secret reasoning/);
	assert.match(result.conversation, /Assistant: Inspecting the built-in sessions plugin\.\n\[tool call: read\]/);
	assert.match(result.conversation, /\[tool result: 11 bytes\]/);
	assert.equal(result.tokens, estimateTokens(result.conversation));
});

test("buildSummaryPrompt switches between full re-summarize and incremental update prompts", () => {
	const full = buildSummaryPrompt({
		conversation: "User: fix flaky test",
		lastSummary: "",
		shouldResummarize: true,
	});
	assert.match(full, /SINGLE SHOT line/);
	assert.doesNotMatch(full, /<summary>/);

	const inc = buildSummaryPrompt({
		conversation: "User: fix flaky test",
		lastSummary: "Fix flaky auth test in CI",
		shouldResummarize: false,
	});
	assert.match(inc, /<summary>Fix flaky auth test in CI<\/summary>/);
	assert.match(inc, /repeat it verbatim/);
});

test("sanitizeSummary collapses newlines, strips quotes/control chars, and never splits surrogate pairs", () => {
	assert.equal(sanitizeSummary('  "Port pi-session-summary\nto Pi Roam"\x00  '), "Port pi-session-summary to Pi Roam");
	assert.equal(sanitizeSummary("`Refactor auth middleware`"), "Refactor auth middleware");
	assert.equal(
		sanitizeSummary("<summary>Testing Erica tactics & RAVE fixes in Pachi</summary>"),
		"Testing Erica tactics & RAVE fixes in Pachi",
	);
	assert.equal(sanitizeSummary('"<SUMMARY><summary>Nested tags</summary></SUMMARY>"'), "Nested tags");
	assert.equal(sanitizeSummary("<summary>Truncated tag output"), "Truncated tag output");
	assert.equal(sanitizeSummary("<summary>Truncated closing</summ"), "Truncated closing");
	assert.equal(
		sanitizeSummary("Fix <summary>Details</summary> rendering in Markdown"),
		"Fix <summary>Details</summary> rendering in Markdown",
	);
	// 99 'a' chars + a 2-code-unit emoji (total length 101) must clamp to 99, not split the surrogate pair.
	const emoji = "🚀";
	const withEmoji = `${"a".repeat(99)}${emoji}`;
	assert.equal(withEmoji.length, 101);
	const clamped = sanitizeSummary(withEmoji, 100);
	assert.equal(clamped.length, 99);
	assert.equal(clamped, "a".repeat(99));

	assert.equal(nameFromFirstMessage("line one\nline two\t\x07"), "line one line two");
});

test("extractErrorCode pulls structured JSON error codes and falls back to plain strings", () => {
	assert.equal(
		extractErrorCode(JSON.stringify({ detail: { code: "invalid_workspace_selected" } })),
		"invalid_workspace_selected",
	);
	assert.equal(extractErrorCode(JSON.stringify({ error: { code: "rate_limit_exceeded" } })), "rate_limit_exceeded");
	assert.equal(extractErrorCode("HTTP 503 Service Unavailable"), "HTTP 503 Service Unavailable");
	assert.equal(formatUsd(0), "$0");
	assert.equal(formatUsd(0.00123), "$0.0012");
});
