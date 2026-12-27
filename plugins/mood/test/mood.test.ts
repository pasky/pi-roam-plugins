// Parsing and the actual Markdown pathway used by Roam's AnswerMarkdown, both writing and committed.

import assert from "node:assert/strict";
import { it } from "node:test";
import { githubTags } from "@earendil-works/elanor-markdown/core";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { committedMood, extractMoods, latestMoodForStatus, latestMoodOf } from "../mood.ts";

it("collects complete emoji in order, ignoring empty and malformed tags", () => {
	assert.deepEqual(
		[...extractMoods("<mood>🙂</mood> hi <mood> 😤 </mood> bye <mood>\n🎉\n</mood>")],
		["🙂", "😤", "🎉"],
	);
	assert.equal(latestMoodOf("no tags here"), undefined);
	assert.equal(latestMoodOf("<mood>  </mood> <mood>not an emoji</mood> *[note]*"), undefined);
	assert.equal(latestMoodOf("<mood>👩🏽‍💻</mood> <mood>😄😄</mood>"), "👩🏽‍💻");
	assert.equal(latestMoodOf("<mood>🙂</mood>...<mood>😎</mood>"), "😎");
});

it("reads raw tags, bracketed markers and already styled CLI markers in document order", () => {
	assert.equal(latestMoodOf("intro *[🧪]* middle *[🤨]* end *[🫡]*"), "🫡");
	assert.equal(latestMoodOf("raw <mood>😀</mood> then styled *[🫡]*"), "🫡");
	assert.deepEqual([...extractMoods("[<mood>🙂</mood>] here [<mood>✅</mood>]")], ["🙂", "✅"]);
	assert.deepEqual([...extractMoods("*[<mood>🙂</mood>]* here *[<mood>✅</mood>]*")], ["🙂", "✅"]);
});

it("reads text and thinking in order, never signatures, redacted blocks or tool arguments", () => {
	const message = fauxAssistantMessage([
		{ type: "thinking", thinking: "hmm <mood>🤔</mood>" },
		{ ...fauxText("progress <mood>🙂</mood>"), textSignature: "<mood>😈</mood>" },
		{ type: "thinking", thinking: "<mood>😤</mood>", redacted: true },
		fauxToolCall("bash", { command: "echo '<mood>😅</mood>'" }),
	]);
	const original = structuredClone(message);
	assert.equal(latestMoodForStatus(message), "🙂");
	assert.deepEqual(message, original);
	assert.equal(latestMoodForStatus({ content: message.content.slice(0, 1) }), "🤔");
	assert.equal(latestMoodForStatus(fauxAssistantMessage("no mood")), undefined);
});

it("selects the most recent assistant mood across turns, not a quoted marker from a user", () => {
	assert.equal(committedMood([]), undefined);
	const first = fauxAssistantMessage("<mood>🙂</mood>");
	const last = fauxAssistantMessage("Done. [<mood>🎉</mood>]");
	assert.equal(
		committedMood([
			{ model: [first] },
			{ model: [last] },
			{},
			{ model: [{ role: "user", content: "<mood>😳</mood>", timestamp: 2 }, fauxAssistantMessage("plain")] },
		]),
		"🎉",
	);
});

function render(text: string, writing: boolean): string {
	return renderToStaticMarkup(createElement(Markdown, { text, writing, breaks: true, allowedTags: githubTags }));
}

it("shows upright bracketed markers in one paragraph while writing and after commit", () => {
	const answer = "[<mood>🙂</mood>] All tests pass. [<mood>🎉</mood>]";
	const finalHtml = render(answer, false);
	assert.doesNotMatch(finalHtml, /mood|<em\b/);
	assert.match(finalHtml, /\[🙂\] All tests .*pass\. \[🎉\]/);
	assert.equal(finalHtml.match(/<p\b/g)?.length, 1);

	const streamingHtml = render(`${answer} `, true);
	assert.doesNotMatch(streamingHtml, /mood|<em\b/);
	assert.match(streamingHtml, /\[🙂\] All tests pass\. \[🎉\]/);
	assert.equal(streamingHtml.match(/<p\b/g)?.length, 1);
});

it("keeps the previous mood through every prefix of the streaming marker without flashing a tag", () => {
	const before = "[<mood>🙂</mood>] then ";
	const marker = "[<mood>😤</mood>]";
	for (let i = 1; i <= marker.length; i++) {
		const text = before + marker.slice(0, i);
		const html = render(text, true);
		assert.doesNotMatch(html, /mood|&lt;|😤|<em\b/);
		assert.match(html, /\[🙂\]/);
		assert.equal(latestMoodOf(text), i < marker.indexOf("]") ? "🙂" : "😤");
	}
	assert.match(render(`${before + marker} `, true), /\[😤\]/);
	assert.match(render(before + marker, false), /\[😤\]/);
	assert.doesNotMatch(render(before + marker, false), /<em\b/);
});

it("renders bare CLI tags without markup and leaves real comparisons and code intact", () => {
	for (const partial of ["<", "<m", "<moo", "<mood>", "<mood>😤</mo"]) {
		assert.doesNotMatch(render(`working ${partial}`, true), /&lt;|mood/);
		assert.equal(latestMoodOf(`working ${partial}`), undefined);
	}
	const html = render("if a < b then <mood>🤔</mood>\n\n```\ndef f():\n    return 1\n```", false);
	assert.match(html, /if a &lt; b/);
	assert.match(html, /🤔/);
	assert.doesNotMatch(html, /mood/);
	assert.match(html, / {4}return 1/);
});
