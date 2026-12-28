// Real Chromium browser tests for pasky.quote-react against Elanor's real Composer.Root.

import assert from "node:assert/strict";
import { it } from "node:test";
import { Composer, type ComposerChip, type ComposerValue } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { QuoteReactPart } from "../popup.tsx";

const WORKSPACE = "test-workspace" as WorkspaceId;
const SESSION_A = "test-session-a" as SessionId;
const SESSION_B = "test-session-b" as SessionId;

function plainTextOf(value: ComposerValue<ComposerChip>): string {
	return value.map((segment) => (typeof segment === "string" ? segment : `[${segment.label}]`)).join("");
}

function TestConversationPane({
	session,
	paneAttr,
	messages: chatLines,
	onValue,
	paneWidth = "100%",
	columnWidth = "440px",
}: {
	readonly session: SessionId;
	readonly paneAttr: string;
	readonly messages: readonly { readonly id: string; readonly text: string }[];
	readonly onValue: (text: string) => void;
	readonly paneWidth?: string;
	readonly columnWidth?: string;
}) {
	const [value, setValue] = useState<ComposerValue<ComposerChip>>([]);

	const update = (next: ComposerValue<ComposerChip>) => {
		setValue(next);
		onValue(plainTextOf(next));
	};

	return (
		<div
			data-pane-body=""
			data-test-pane={paneAttr}
			style={{
				display: "flex",
				flexDirection: "column",
				width: paneWidth,
				height: "600px",
				position: "relative",
			}}
		>
			<div
				data-transcript-scroller=""
				tabIndex={-1}
				style={{
					flex: 1,
					overflowY: "auto",
					position: "relative",
				}}
			>
				<div
					data-selectable=""
					style={{
						width: columnWidth,
						marginInline: "auto",
						padding: "16px",
						userSelect: "text",
					}}
				>
					{chatLines.map((line) => (
						<p data-test-msg={line.id} key={line.id} style={{ marginBlock: "12px", lineHeight: 1.5 }}>
							{line.text}
						</p>
					))}
				</div>
			</div>
			<div style={{ padding: "12px", borderTop: "1px solid #444" }}>
				<Composer.Root<ComposerChip>
					onValueChange={update}
					renderChip={(chip) => <span>{chip.label}</span>}
					toText={plainTextOf}
					value={value}
				>
					<Composer.InputGroup data-composer-field="">
						<Composer.Prompt aria-label={`Prompt ${paneAttr}`} data-message="" />
					</Composer.InputGroup>
					<div data-composer-below="">
						<span style={{ display: "contents" }}>
							<QuoteReactPart focus={() => {}} insert={() => {}} where={{ workspace: WORKSPACE, session }} />
						</span>
					</div>
				</Composer.Root>
			</div>
		</div>
	);
}

function selectTextIn(element: HTMLElement, startOffset?: number, endOffset?: number): void {
	const textNode = element.firstChild;
	assert.ok(textNode !== null && textNode.nodeType === Node.TEXT_NODE, "expected text node");
	const range = document.createRange();
	const len = textNode.textContent?.length ?? 0;
	range.setStart(textNode, startOffset ?? 0);
	range.setEnd(textNode, endOffset ?? len);
	const selection = window.getSelection();
	assert.ok(selection !== null);
	selection.removeAllRanges();
	selection.addRange(range);
	document.dispatchEvent(new Event("selectionchange"));
}

it("opens on the right of the column, appends formatted quote+reaction on Enter, and stacks multiple reactions", async () => {
	let latest = "";
	const page = await componentPage();
	page.render(
		<TestConversationPane
			messages={[
				{ id: "m1", text: "We should cache the provider quota response for five minutes in SQLite." },
				{
					id: "m2",
					text: "Another long design paragraph discussing how we can split the background refresh worker into separate per-provider timers so a slow upstream endpoint never delays fast local checks or stalls user-triggered refreshes, while persisting last-known quota snapshots in SQLite with exponential backoff and clean jittered scheduling across restarts.",
				},
			]}
			onValue={(text) => {
				latest = text;
			}}
			paneAttr="main"
			session={SESSION_A}
		/>,
	);

	const { m1, column } = await waitFor(() => {
		const msg = document.querySelector<HTMLElement>('[data-test-msg="m1"]');
		const col = document.querySelector<HTMLElement>("[data-selectable]");
		assert.ok(msg !== null && col !== null);
		return { m1: msg, column: col };
	});

	// 1. Highlight text in m1 -> popup appears to the right of the column.
	selectTextIn(m1);
	const popup = await waitFor(
		() => {
			const el = document.querySelector<HTMLElement>("[data-pasky-quote-react-popup]");
			assert.ok(el !== null, "expected quote-react popup to open");
			return el;
		},
		{ timeout: 3000 },
	);

	const columnRect = column.getBoundingClientRect();
	const popupRect = popup.getBoundingClientRect();
	assert.equal(popup.getAttribute("data-placement"), "margin");
	assert.ok(
		popupRect.left >= columnRect.right,
		`expected popup right of column (${popupRect.left} >= ${columnRect.right})`,
	);

	// The first quoted line stands level with the first selected one: their capitals' tops, so their middles differ a little.
	const lineMiddle = (element: Element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const line = range.getClientRects()[0]!;
		return (line.top + line.bottom) / 2;
	};
	const preview = popup.querySelector("[data-pasky-quote-react-preview]")!;
	await waitFor(() => {
		const apart = lineMiddle(preview) - lineMiddle(m1);
		assert.ok(Math.abs(apart) <= 3, `expected level lines, ${apart}px apart`);
	});

	// Native Ctrl+C must NOT be intercepted or steal focus.
	const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]");
	assert.ok(scroller !== null);
	scroller.focus();
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true }));
	assert.notEqual(document.activeElement?.getAttribute("data-pasky-quote-react-input"), "");
	assert.equal(window.getSelection()?.isCollapsed, false);

	// Type reaction directly without clicking (type-to-capture!) and verify Shift+Enter + Enter.
	document.dispatchEvent(new KeyboardEvent("keydown", { key: "L", bubbles: true, cancelable: true }));
	const input = await waitFor(() => {
		const el = document.querySelector<HTMLTextAreaElement>("[data-pasky-quote-react-input]");
		assert.ok(el !== null && el.value === "L");
		assert.equal(document.activeElement, el);
		return el;
	});

	const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
	assert.ok(setter !== undefined);
	setter.call(input, "Looks good, keep WAL enabled.");
	input.dispatchEvent(new Event("input", { bubbles: true }));

	// Shift+Enter should NOT submit.
	input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true }));
	assert.equal(latest, "");

	// Plain Enter appends to composer, closes popup, and returns focus to the chat input so Enter can submit immediately.
	const prompt = document.querySelector<HTMLElement>("[data-composer-field] [data-message]");
	assert.ok(prompt !== null);
	input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
	await waitFor(() => {
		assert.equal(document.querySelector("[data-pasky-quote-react-popup]"), null);
		assert.equal(document.activeElement, prompt);
		assert.equal(
			latest,
			"> We should cache the provider quota response for five minutes in SQLite.\nLooks good, keep WAL enabled.\n",
		);
	});

	// 2. Highlight long paragraph m2 -> preview & inserted quote are middle-ellipsed, separated by a blank line.
	const m2 = document.querySelector<HTMLElement>('[data-test-msg="m2"]');
	assert.ok(m2 !== null);
	selectTextIn(m2);

	const input2 = await waitFor(() => {
		const el = document.querySelector<HTMLTextAreaElement>("[data-pasky-quote-react-input]");
		assert.ok(el !== null);
		return el;
	});
	const preview2 = document.querySelector<HTMLElement>("[data-pasky-quote-react-preview]");
	assert.ok(preview2 !== null);
	assert.ok(preview2.textContent.includes(" … "), "expected middle-ellipsed preview");
	assert.ok(preview2.scrollHeight <= preview2.clientHeight, "expected all of the quote to show");
	const shown = preview2.textContent;

	input2.focus();
	setter.call(input2, "Yes, isolate per provider.");
	input2.dispatchEvent(new Event("input", { bubbles: true }));
	input2.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

	await waitFor(() => {
		assert.equal(document.querySelector("[data-pasky-quote-react-popup]"), null);
		assert.ok(
			latest.startsWith(
				"> We should cache the provider quota response for five minutes in SQLite.\nLooks good, keep WAL enabled.\n\n> ",
			),
			`unexpected stacked draft: ${latest}`,
		);
		assert.ok(latest.includes(`> ${shown}\n`), "expected the quote as the popup showed it");
		assert.ok(latest.endsWith("\nYes, isolate per provider.\n"), `unexpected tail: ${latest}`);
	});

	// 3. A reaction taller than the input leaves it scrolled to the bottom, wherever it was before.
	selectTextIn(m1);
	const input3 = await waitFor(() => {
		const el = document.querySelector<HTMLTextAreaElement>("[data-pasky-quote-react-input]");
		assert.ok(el !== null);
		return el;
	});
	input3.focus();
	setter.call(input3, Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n"));
	input3.dispatchEvent(new Event("input", { bubbles: true }));
	input3.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
	await waitFor(() => {
		assert.ok(latest.endsWith("line 59\n"));
		let scrolling = prompt.parentElement;
		while (scrolling !== null && scrolling.scrollHeight <= scrolling.clientHeight)
			scrolling = scrolling.parentElement;
		assert.ok(
			scrolling !== null && scrolling.closest("[data-composer-field]") !== null,
			"expected the chat input to overflow",
		);
		const left = scrolling.scrollHeight - scrolling.clientHeight - scrolling.scrollTop;
		assert.ok(scrolling.scrollTop > 0 && left <= 1, `expected the bottom, ${left}px left`);
	});
});

it("dismisses on Escape without modifying the composer and isolates selections across split panes", async () => {
	let latestA = "";
	let latestB = "";
	const page = await componentPage();
	page.render(
		<div style={{ display: "flex", gap: "16px", width: "100%" }}>
			<TestConversationPane
				columnWidth="240px"
				messages={[{ id: "a1", text: "Message inside main pane A." }]}
				onValue={(text) => {
					latestA = text;
				}}
				paneAttr="pane-a"
				paneWidth="50%"
				session={SESSION_A}
			/>
			<TestConversationPane
				columnWidth="240px"
				messages={[{ id: "b1", text: "Message inside subagent pane B." }]}
				onValue={(text) => {
					latestB = text;
				}}
				paneAttr="pane-b"
				paneWidth="50%"
				session={SESSION_B}
			/>
		</div>,
	);

	const { a1, b1 } = await waitFor(() => {
		const first = document.querySelector<HTMLElement>('[data-test-msg="a1"]');
		const second = document.querySelector<HTMLElement>('[data-test-msg="b1"]');
		assert.ok(first !== null && second !== null);
		return { a1: first, b1: second };
	});

	// Select in pane A, then Escape -> closes cleanly with no draft change.
	selectTextIn(a1);
	const inputA = await waitFor(() => {
		const el = document.querySelector<HTMLTextAreaElement>("[data-pasky-quote-react-input]");
		assert.ok(el !== null);
		return el;
	});
	inputA.focus();
	inputA.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
	await waitFor(() => {
		assert.equal(document.querySelector("[data-pasky-quote-react-popup]"), null);
	});
	assert.equal(latestA, "");

	// Select in pane B -> only ONE popup opens, and Enter appends exclusively to pane B's composer.
	selectTextIn(b1);
	const inputB = await waitFor(() => {
		const popups = document.querySelectorAll("[data-pasky-quote-react-popup]");
		assert.equal(popups.length, 1);
		const el = popups[0]?.querySelector<HTMLTextAreaElement>("[data-pasky-quote-react-input]");
		assert.ok(el !== null && el !== undefined);
		return el;
	});

	inputB.focus();
	const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
	assert.ok(setter !== undefined);
	setter.call(inputB, "Only for subagent B.");
	inputB.dispatchEvent(new Event("input", { bubbles: true }));
	inputB.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

	await waitFor(() => {
		assert.equal(latestB, "> Message inside subagent pane B.\nOnly for subagent B.\n");
	});
	assert.equal(latestA, "");
});
