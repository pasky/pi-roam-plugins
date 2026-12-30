// Real Chromium browser tests for pasky.keyboard-flow running against Pi Roam's real PlainList component.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import {
	OpenConversationProvider,
	type SessionSide,
	SessionSideProvider,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { PlainList } from "../../../node_modules/@earendil-works/pi-roam/plugins/transcript/list/plain-list.tsx";
import { NextResponse, PreviousResponse } from "../commands.ts";
import { KeyboardFlowController } from "../flow.tsx";

const SESSION = "test-session-real" as SessionId;
const MAIN = "main" as ConversationKey;

const NOOP_SIDE: SessionSide = {
	area: "test-area",
	open: () => {},
};

type FakeRow = {
	readonly key: string;
	readonly kind: "edge" | "user" | "tool" | "answer";
	readonly index: number;
	readonly height: number;
};

/** Builds a tool-heavy conversation (12 rows & ~2,800px per turn) that exceeds PlainList's KEEP_ROWS=30 & EARLIER_WITHIN. */
function makeToolHeavyRows(fromTurn: number, toTurnExclusive: number): FakeRow[] {
	const rows: FakeRow[] = [];
	for (let i = fromTurn; i < toTurnExclusive; i++) {
		rows.push({ key: `u:${i}`, kind: "user", index: i, height: 48 });
		for (let c = 0; c < 10; c++) {
			rows.push({ key: `t:${i}:${c}`, kind: "tool", index: i, height: 240 });
		}
		rows.push({ key: `a:${i}`, kind: "answer", index: i, height: 220 });
	}
	return rows;
}

function RealPlainListSession({
	initialRows,
	earlierPage,
}: {
	readonly initialRows: readonly FakeRow[];
	readonly earlierPage?: readonly FakeRow[];
}) {
	const [rows, setRows] = useState<readonly FakeRow[]>(() =>
		earlierPage === undefined ? initialRows : [{ key: "edge", kind: "edge", index: -1, height: 24 }, ...initialRows],
	);
	const [hasMore, setHasMore] = useState(earlierPage !== undefined);
	const [loading, setLoading] = useState(false);

	const onEarlier = () => {
		if (!hasMore || loading || earlierPage === undefined) return;
		setLoading(true);
		setTimeout(() => {
			setRows((current) => [...earlierPage, ...current.filter((r) => r.key !== "edge")]);
			setHasMore(false);
			setLoading(false);
		}, 400);
	};

	return (
		<CommandScope>
			<OpenConversationProvider value={() => {}}>
				<SessionSideProvider value={NOOP_SIDE}>
					<div
						data-coding-session={SESSION}
						style={{ height: 520, width: 760, display: "flex", flexDirection: "column" }}
					>
						<div
							data-pane="transcript"
							data-pane-body=""
							style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
							tabIndex={-1}
						>
							<PlainList<FakeRow>
								anchorAliasOf={() => undefined}
								anchorOf={(r) => r.key}
								deferEarlier={false}
								earlier={hasMore}
								growing={false}
								onEarlier={onEarlier}
								renderRow={(r) =>
									r.kind === "edge" ? (
										<div data-transcript-edge={loading ? "loading" : "more"} style={{ height: r.height }}>
											Loading earlier…
										</div>
									) : r.kind === "answer" ? (
										<article
											data-test-turn={String(r.index)}
											data-transcript-answer="final"
											style={{ height: r.height }}
										>
											Answer #{r.index}
										</article>
									) : r.kind === "user" ? (
										<div data-transcript-user="own" style={{ height: r.height }}>
											User #{r.index}
										</div>
									) : (
										<div data-transcript-activity="" style={{ height: r.height }}>
											Tool #{r.index}
										</div>
									)
								}
								restoreAnchor={() => false}
								rows={rows}
								toEndLabel="Scroll to end"
							/>
							<div data-composer="" style={{ height: 60, flex: "none" }}>
								<div data-composer-field="">
									<div
										contentEditable
										data-message=""
										style={{ minHeight: 40 }}
										suppressContentEditableWarning
									/>
								</div>
							</div>
						</div>
						<KeyboardFlowController conversation={MAIN} open={() => {}} session={SESSION} />
					</div>
				</SessionSideProvider>
			</OpenConversationProvider>
		</CommandScope>
	);
}

function invokeRegistered(commandId: string): void {
	const available = commandsAt(document.activeElement);
	const found = available.find((c) => c.command === commandId);
	assert.ok(found !== undefined, `command ${commandId} should be registered`);
	found.handler.run(undefined);
}

function parkedTurn(scroller: HTMLElement): number | null {
	const sTop = scroller.getBoundingClientRect().top;
	for (const el of scroller.querySelectorAll<HTMLElement>('[data-transcript-answer="final"]')) {
		const row = el.closest<HTMLElement>("[data-row-key]") ?? el;
		const top = row.getBoundingClientRect().top - sTop;
		if (Math.abs(top - 16) <= 6) return Number(el.getAttribute("data-test-turn"));
	}
	return null;
}

it("steps through EVERY tool-heavy response (including undrawn KEEP_ROWS & async earlier pages) and back to end", async () => {
	const page = await componentPage();
	// Turns 0..2 arrive asynchronously via onEarlier; turns 3..7 start in the model (with KEEP_ROWS=30 only drawing turns 6..7!).
	page.render(<RealPlainListSession earlierPage={makeToolHeavyRows(0, 3)} initialRows={makeToolHeavyRows(3, 8)} />);

	const scroller = await waitFor(() => {
		const el = document.querySelector<HTMLElement>("[data-transcript-scroller]");
		assert.ok(el !== null && el.querySelector("[data-row-key][data-seen]") !== null);
		return el;
	});
	const paneBody = document.querySelector<HTMLElement>('[data-pane="transcript"][data-pane-body]')!;
	const prompt = document.querySelector<HTMLElement>("[data-composer-field] [data-message]")!;

	// Auto-focus: focusing transcript pane body forwards to prompt.
	paneBody.focus();
	await waitFor(() => assert.equal(document.activeElement, prompt));

	// Step backwards all the way from turn 7 -> 6 -> 5 -> 4 -> 3 -> 2 -> 1 -> 0!
	for (const expected of [6, 5, 4, 3, 2, 1, 0]) {
		invokeRegistered(PreviousResponse.id);
		await waitFor(
			() => assert.equal(parkedTurn(scroller), expected, `PreviousResponse should park cleanly on turn ${expected}`),
			{ timeout: 2500 },
		);
	}

	// Pressing Previous again at turn 0 stays cleanly parked on turn 0 (no random jump!).
	invokeRegistered(PreviousResponse.id);
	await waitFor(() => assert.equal(parkedTurn(scroller), 0, "stays parked on turn 0 at conversation start"), {
		timeout: 2000,
	});

	// Step forwards through turns 1..7 and then back to the very end (re-engaging follow mode so to-end button hides!).
	for (const expected of [1, 2, 3, 4, 5, 6]) {
		invokeRegistered(NextResponse.id);
		await waitFor(
			() => assert.equal(parkedTurn(scroller), expected, `NextResponse should park cleanly on turn ${expected}`),
			{ timeout: 2000 },
		);
	}
	invokeRegistered(NextResponse.id);
	await waitFor(() => {
		const fromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
		assert.ok(fromBottom <= 4, `should reach bottom, remaining=${fromBottom}`);
		const toEnd = document.querySelector("[data-transcript-to-end]");
		assert.equal(toEnd?.getAttribute("data-shown"), null, "to-end button should hide (follow mode re-engaged)");
	});
});

it("scrolls with PageUp/PageDown (re-engaging follow mode) and ArrowUp at start / ArrowDown at end of prompt", async () => {
	const page = await componentPage();
	page.render(<RealPlainListSession initialRows={makeToolHeavyRows(0, 4)} />);

	const scroller = await waitFor(() => {
		const el = document.querySelector<HTMLElement>("[data-transcript-scroller]");
		assert.ok(el !== null && el.querySelector("[data-row-key][data-seen]") !== null);
		return el;
	});
	const prompt = document.querySelector<HTMLElement>("[data-composer-field] [data-message]")!;
	prompt.focus();

	const bottomTop = scroller.scrollTop;
	// Empty prompt: PageUp scrolls up, PageDown back to bottom re-engages follow mode.
	await page.user.keyboard("{PageUp}");
	await waitFor(() => assert.ok(scroller.scrollTop < bottomTop - 100, "PageUp scrolls transcript up"));
	await waitFor(() =>
		assert.equal(document.querySelector("[data-transcript-to-end]")?.getAttribute("data-shown"), ""),
	);

	await page.user.keyboard("{PageDown}");
	await waitFor(() => {
		const remaining = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
		assert.ok(remaining <= 4, "PageDown reaches bottom");
		assert.equal(
			document.querySelector("[data-transcript-to-end]")?.getAttribute("data-shown"),
			null,
			"PageDown to bottom re-engages follow mode",
		);
	});

	// Empty prompt: ArrowUp scrolls up by ~40px smoothly, ArrowDown scrolls back down and re-engages follow mode.
	const beforeArrow = scroller.scrollTop;
	await page.user.keyboard("{ArrowUp}");
	await waitFor(() =>
		assert.ok(scroller.scrollTop <= beforeArrow - 35, "ArrowUp at start of empty prompt scrolls up"),
	);
	const afterArrowUp = scroller.scrollTop;
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() =>
		assert.ok(scroller.scrollTop >= afterArrowUp + 35, "ArrowDown at end of empty prompt scrolls down"),
	);

	// Non-empty prompt with caret in the middle: ArrowUp/ArrowDown do NOT scroll the transcript.
	prompt.textContent = "hello world";
	const textNode = prompt.firstChild!;
	const sel = window.getSelection()!;
	const mid = document.createRange();
	mid.setStart(textNode, 5);
	mid.collapse(true);
	sel.removeAllRanges();
	sel.addRange(mid);
	await page.user.keyboard("{PageUp}");
	await waitFor(() => assert.ok(scroller.scrollTop <= bottomTop - 350));
	// Let the smooth PageUp animation finish before snapshotting midScroll.
	for (let still = 0, last = scroller.scrollTop; still < 5; last = scroller.scrollTop) {
		await new Promise(requestAnimationFrame);
		still = scroller.scrollTop === last ? still + 1 : 0;
	}
	const midScroll = scroller.scrollTop;
	// Put caret back at offset 5 and press ArrowUp -> should NOT scroll!
	mid.setStart(textNode, 5);
	mid.collapse(true);
	sel.removeAllRanges();
	sel.addRange(mid);
	await page.user.keyboard("{ArrowUp}");
	await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
	assert.equal(scroller.scrollTop, midScroll, "ArrowUp with caret in middle of text must not scroll transcript");

	// Put caret at start (offset 0) and press ArrowUp -> SHOULD scroll up!
	const startRange = document.createRange();
	startRange.setStart(textNode, 0);
	startRange.collapse(true);
	sel.removeAllRanges();
	sel.addRange(startRange);
	await page.user.keyboard("{ArrowUp}");
	await waitFor(() =>
		assert.ok(scroller.scrollTop <= midScroll - 35, "ArrowUp at start of non-empty prompt scrolls up"),
	);

	// Put caret at end (offset 11) and press ArrowDown -> SHOULD scroll down!
	const afterStartUp = scroller.scrollTop;
	const endRange = document.createRange();
	endRange.setStart(textNode, 11);
	endRange.collapse(true);
	sel.removeAllRanges();
	sel.addRange(endRange);
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() =>
		assert.ok(scroller.scrollTop >= afterStartUp + 35, "ArrowDown at end of non-empty prompt scrolls down"),
	);

	// Held ArrowUp (12 rapid repeats at ~25ms intervals) must accumulate cleanly (~480px), not stall!
	prompt.textContent = "";
	const beforeHold = scroller.scrollTop;
	for (let i = 0; i < 12; i++) {
		prompt.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true, repeat: i > 0 }),
		);
		await new Promise((r) => setTimeout(r, 25));
	}
	await waitFor(() => {
		const moved = beforeHold - scroller.scrollTop;
		assert.ok(moved >= 420, `held ArrowUp (12x40px) should accumulate to >=420px, got ${moved}`);
	});
});
