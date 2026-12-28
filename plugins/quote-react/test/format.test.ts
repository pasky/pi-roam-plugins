import assert from "node:assert/strict";
import test from "node:test";
import {
	appendPlan,
	computePopupPlacement,
	DEFAULT_MAX_QUOTE_LENGTH,
	ellipsizeMiddle,
	formatReactionBlock,
	normalizeQuote,
} from "../format.ts";

test("normalizeQuote collapses newlines and repeated whitespace into single spaces", () => {
	assert.equal(normalizeQuote("  first line\n\n\tsecond   line  "), "first line second line");
	assert.equal(normalizeQuote("   \n\t  "), "");
});

test("ellipsizeMiddle keeps short quotes intact and middle-ellipses long quotes at clean word boundaries", () => {
	const short = "Keep the TTL at five minutes by default.";
	assert.equal(ellipsizeMiddle(short), short);

	const long =
		"When iterating on a complex architecture design we usually discuss five or six separate points in one long assistant reply so quoting the entire paragraph would clutter the composer input.";
	const capped = ellipsizeMiddle(long, 90);
	assert.ok(capped.includes(" … "), `expected middle ellipsis in: ${capped}`);
	assert.ok(Array.from(capped).length <= 90, `expected <= 90 code points, got ${Array.from(capped).length}`);
	assert.ok(capped.startsWith("When iterating on a complex"), `unexpected head: ${capped}`);
	assert.ok(capped.endsWith("composer input."), `unexpected tail: ${capped}`);
	// Should not chop mid-word at the ellipsis boundary.
	const [head, tail] = capped.split(" … ");
	assert.ok(head !== undefined && tail !== undefined);
	assert.ok(long.startsWith(`${head} `), `head chopped mid-word: ${head}`);
	assert.ok(long.endsWith(` ${tail}`), `tail chopped mid-word: ${tail}`);
});

test("ellipsizeMiddle handles space-less strings and emoji surrogate pairs safely", () => {
	const url = `https://example.com/${"a".repeat(80)}/${"b".repeat(80)}`;
	const cappedUrl = ellipsizeMiddle(url, 60);
	assert.ok(cappedUrl.includes(" … "));
	assert.ok(Array.from(cappedUrl).length <= 60);

	const emojis = `${"🔥".repeat(40)} middle ${"🚀".repeat(40)}`;
	const cappedEmoji = ellipsizeMiddle(emojis, 30);
	assert.ok(cappedEmoji.includes(" … "));
	// Verify no unpaired UTF-16 surrogates remain.
	assert.equal(/[\uD800-\uDFFF]/.test(cappedEmoji.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")), false);
});

test("formatReactionBlock produces Markdown blockquote followed by reaction body", () => {
	assert.equal(
		formatReactionBlock("  use SQLite\nfor storage  ", "  agreed, simpler ops\nkeep WAL on  "),
		"> use SQLite for storage\nagreed, simpler ops\nkeep WAL on\n",
	);
	assert.equal(DEFAULT_MAX_QUOTE_LENGTH, 280);
});

test("appendPlan separates consecutive reactions cleanly and handles empty, whitespace, and chip drafts", () => {
	assert.deepEqual(appendPlan([]), { replaceWhitespaceLength: null, prefix: "" });
	assert.deepEqual(appendPlan(["   \n "]), { replaceWhitespaceLength: 5, prefix: "" });
	assert.deepEqual(appendPlan(["> q1\nr1"]), { replaceWhitespaceLength: null, prefix: "\n\n" });
	assert.deepEqual(appendPlan(["> q1\nr1\n"]), { replaceWhitespaceLength: null, prefix: "\n" });
	assert.deepEqual(appendPlan(["> q1\nr1\n\n"]), { replaceWhitespaceLength: null, prefix: "" });
	// Trailing mention/quote chip counts as content, so it needs a blank line separator.
	assert.deepEqual(appendPlan(["see ", { kind: "mention", id: "1" }]), {
		replaceWhitespaceLength: null,
		prefix: "\n\n",
	});
	assert.deepEqual(appendPlan([{ kind: "mention", id: "1" }, "\n"]), {
		replaceWhitespaceLength: null,
		prefix: "\n",
	});
});

test("computePopupPlacement sits in the right margin on wide panes and docks cleanly below/above on narrow panes", () => {
	const wide = computePopupPlacement({
		selection: { left: 320, right: 900, top: 260, bottom: 290, width: 580, height: 30 },
		scroller: { left: 0, right: 1440, top: 48, bottom: 900, width: 1440, height: 852 },
		column: { left: 304, right: 1136, top: 48, bottom: 2000, width: 832, height: 1952 },
		viewportWidth: 1440,
		viewportHeight: 960,
		popupHeight: 104,
		firstLineMiddle: 275,
		quoteLineMiddle: 25,
	});
	assert.equal(wide.placement, "margin");
	assert.ok(wide.left >= 1148, `expected popup right of column (1136+12), got ${wide.left}`);
	assert.ok(wide.left + wide.width <= 1440 - 22, "expected popup clear of right scrollbar gutter");
	assert.equal(wide.top, 250);

	const narrow = computePopupPlacement({
		selection: { left: 40, right: 560, top: 240, bottom: 280, width: 520, height: 40 },
		scroller: { left: 0, right: 600, top: 48, bottom: 800, width: 600, height: 752 },
		column: { left: 0, right: 600, top: 48, bottom: 1600, width: 600, height: 1552 },
		viewportWidth: 600,
		viewportHeight: 900,
		popupHeight: 104,
		firstLineMiddle: 275,
		quoteLineMiddle: 25,
	});
	assert.equal(narrow.placement, "below");
	assert.equal(narrow.top, 288);
	assert.equal(narrow.left + narrow.width, 600 - 22);

	const narrowNearBottom = computePopupPlacement({
		selection: { left: 40, right: 560, top: 720, bottom: 760, width: 520, height: 40 },
		scroller: { left: 0, right: 600, top: 48, bottom: 800, width: 600, height: 752 },
		column: { left: 0, right: 600, top: 48, bottom: 1600, width: 600, height: 1552 },
		viewportWidth: 600,
		viewportHeight: 900,
		popupHeight: 104,
		firstLineMiddle: 275,
		quoteLineMiddle: 25,
	});
	assert.equal(narrowNearBottom.placement, "above");
	assert.equal(narrowNearBottom.top, 720 - 104 - 8);
});
