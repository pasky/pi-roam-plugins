import assert from "node:assert/strict";
import test from "node:test";
import { findTranscriptContainer, findTranscriptPaneBody, pageScrollDelta, terminalPaneState } from "../dom.ts";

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

test("pageScrollDelta scrolls 85% of viewport height with a 120px floor", () => {
	assert.equal(pageScrollDelta("up", 800), -680);
	assert.equal(pageScrollDelta("down", 800), 680);
	assert.equal(pageScrollDelta("up", 100), -120);
	assert.equal(pageScrollDelta("down", 0), 120);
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
