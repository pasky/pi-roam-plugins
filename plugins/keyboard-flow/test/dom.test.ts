import assert from "node:assert/strict";
import test from "node:test";
import {
	findAnswerElements,
	findTranscriptContainer,
	findTranscriptPaneBody,
	pageScrollDelta,
	pickResponseJump,
	terminalPaneState,
} from "../dom.ts";

/** Minimal queryable stub for exercising DOM helpers in plain Node tests. */
function fakeNode(
	map: Record<string, FakeNode | null>,
	attrs: Record<string, string> = {},
	disabled = false,
	all: Record<string, FakeNode[]> = {},
): FakeNode {
	return {
		disabled,
		getAttribute: (name: string) => (name in attrs ? attrs[name]! : null),
		querySelector: (selector: string) => map[selector] ?? null,
		querySelectorAll: (selector: string) => all[selector] ?? [],
		closest: () => null,
	};
}

type FakeNode = {
	readonly disabled: boolean;
	getAttribute(name: string): string | null;
	querySelector(selector: string): FakeNode | null;
	querySelectorAll(selector: string): FakeNode[];
	closest(selector: string): FakeNode | null;
};

test("findTranscriptPaneBody and findTranscriptContainer locate the coding frame transcript pane without data-transcript-session", () => {
	const paneBody = fakeNode({});
	const frame = fakeNode({ '[data-pane="transcript"][data-pane-body]': paneBody }, { "data-coding-session": "s1" });
	const doc = fakeNode({}, {}, false, { "[data-coding-session]": [frame] }) as unknown as ParentNode;
	assert.equal(findTranscriptPaneBody("s1", doc), paneBody as unknown as HTMLElement);
	assert.equal(findTranscriptContainer("s1", doc), paneBody as unknown as HTMLElement);
	assert.equal(findTranscriptPaneBody("other", doc), null);
});

test("findAnswerElements measures the enclosing [data-row-key] wrapper so content-visibility: auto rows keep real rects", () => {
	const rowOlder = { getBoundingClientRect: () => ({ top: -800 }) };
	const rowNewer = { getBoundingClientRect: () => ({ top: -200 }) };
	// Skipped descendants inside content-visibility: auto report top === 0, whereas their [data-row-key] wrapper has real top.
	const answerOlder = {
		getBoundingClientRect: () => ({ top: 0 }),
		closest: (sel: string) => (sel === "[data-row-key]" ? rowOlder : null),
	};
	const answerNewer = {
		getBoundingClientRect: () => ({ top: 0 }),
		closest: (sel: string) => (sel === "[data-row-key]" ? rowNewer : null),
	};
	const scroller = {
		querySelectorAll: (sel: string) => (sel === '[data-transcript-answer="final"]' ? [answerNewer, answerOlder] : []),
	} as unknown as ParentNode;
	assert.deepEqual(findAnswerElements(scroller), [rowOlder, rowNewer]);
});

test("pageScrollDelta scrolls 85% of viewport height with a 120px floor", () => {
	assert.equal(pageScrollDelta("up", 800), -680);
	assert.equal(pageScrollDelta("down", 800), 680);
	assert.equal(pageScrollDelta("up", 100), -120);
	assert.equal(pageScrollDelta("down", 0), 120);
});

test("pickResponseJump steps cleanly between responses and returns to the end", () => {
	// Long latest response scrolled off top -> first prev jumps to its top (-350), not skipping it.
	assert.deepEqual(pickResponseJump([-1200, -700, -350], 0, "prev"), { kind: "index", index: 2, delta: -350 });
	// Short latest response already visible (+400), previous response starts off-screen (-150) -> jumps to previous (-150).
	assert.deepEqual(pickResponseJump([-900, -150, 400], 0, "prev"), { kind: "index", index: 1, delta: -150 });
	// Parked at response 1 (offset 0 within epsilon) -> prev steps to response 0, next steps to response 2.
	assert.deepEqual(pickResponseJump([-500, 2, 320], 900, "prev"), { kind: "index", index: 0, delta: -500 });
	assert.deepEqual(pickResponseJump([-500, 2, 320], 900, "next"), { kind: "index", index: 2, delta: 320 });
	// Next response would reach past remainingBottom -> jumps directly to end (re-engaging follow mode).
	assert.deepEqual(pickResponseJump([-500, 0, 320], 300, "next"), { kind: "end" });
	// Parked at the last response's top with scroll left below -> next jumps to end.
	assert.deepEqual(pickResponseJump([-500, 0], 450, "next"), { kind: "end" });
	// Already at the bottom -> next is a no-op; at the very top -> prev is a no-op.
	assert.deepEqual(pickResponseJump([-500, 120], 0, "next"), { kind: "none" });
	assert.deepEqual(pickResponseJump([0, 400], 600, "prev"), { kind: "none" });
});

test("terminalPaneState distinguishes none, loading, empty, running, ended, and unavailable", () => {
	assert.deepEqual(terminalPaneState(fakeNode({}) as unknown as ParentNode), { kind: "none" });

	const refusedPane = fakeNode({ "[data-terminals-refused], [data-terminals-nowhere]": fakeNode({}) });
	assert.deepEqual(terminalPaneState(fakeNode({ "[data-terminals-pane]": refusedPane }) as unknown as ParentNode), {
		kind: "unavailable",
	});

	const disabledBtn = fakeNode({}, {}, true);
	const loadingEmptyPane = fakeNode({
		"[data-terminals-empty]": fakeNode({}),
		"button[data-terminals-new]": disabledBtn,
	});
	assert.deepEqual(
		terminalPaneState(fakeNode({ "[data-terminals-pane]": loadingEmptyPane }) as unknown as ParentNode),
		{ kind: "loading" },
	);

	const enabledBtn = fakeNode({}, {}, false);
	const readyEmptyPane = fakeNode({
		"[data-terminals-empty]": fakeNode({}),
		"button[data-terminals-new]": enabledBtn,
	});
	assert.deepEqual(terminalPaneState(fakeNode({ "[data-terminals-pane]": readyEmptyPane }) as unknown as ParentNode), {
		kind: "empty",
		newButton: enabledBtn as unknown as HTMLButtonElement,
	});

	const input = fakeNode({});
	const runningTerm = fakeNode({ "textarea[data-terminal-input]": input }, { "data-terminal-state": "open" });
	const runningPane = fakeNode({ "[data-terminal]": runningTerm });
	assert.deepEqual(terminalPaneState(fakeNode({ "[data-terminals-pane]": runningPane }) as unknown as ParentNode), {
		kind: "running",
		input: input as unknown as HTMLTextAreaElement,
	});

	const endedTerm = fakeNode({}, { "data-terminal-state": "ended" });
	const endedPane = fakeNode({ "[data-terminal]": endedTerm });
	assert.deepEqual(terminalPaneState(fakeNode({ "[data-terminals-pane]": endedPane }) as unknown as ParentNode), {
		kind: "ended",
	});
});
