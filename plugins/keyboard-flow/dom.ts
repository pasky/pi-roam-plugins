// Pure DOM lookup and decision helpers for keyboard-flow.

/** Interactive elements inside a transcript pane whose clicks should not redirect focus to the composer prompt. */
const INTERACTIVE_SELECTOR = [
	"a",
	"button",
	"input",
	"textarea",
	"select",
	"summary",
	"label",
	'[role="button"]',
	'[role="link"]',
	'[role="menuitem"]',
	'[role="option"]',
	"[data-composer]",
	'[contenteditable="true"]',
	'[contenteditable=""]',
	"[tabindex]:not([data-pane-body], [data-transcript-scroller])",
].join(", ");

/** Finds the element whose `attr` equals `value`, avoiding CSS selector escaping issues. */
export function findByDataAttr(root: ParentNode, attr: string, value: string): HTMLElement | null {
	for (const element of root.querySelectorAll<HTMLElement>(`[${attr}]`)) {
		if (element.getAttribute(attr) === value) return element;
	}
	return null;
}

/** The coding frame wrapping the session's panes, falling back to a standalone transcript container. */
export function findSessionFrame(session: string, root: ParentNode): HTMLElement | null {
	const frame = findByDataAttr(root, "data-coding-session", session);
	if (frame !== null) return frame;
	const transcript = findByDataAttr(root, "data-transcript-session", session);
	if (transcript === null) return null;
	return transcript.closest<HTMLElement>("[data-coding-area]") ?? transcript;
}

/** The transcript pane's focusable `[data-pane-body]` element for `session`, if mounted in a pane layout. */
export function findTranscriptPaneBody(session: string, root: ParentNode): HTMLElement | null {
	const frame = findByDataAttr(root, "data-coding-session", session);
	if (frame !== null) {
		const body = frame.querySelector<HTMLElement>('[data-pane="transcript"][data-pane-body]');
		if (body !== null) return body;
	}
	const transcript = findByDataAttr(root, "data-transcript-session", session);
	return transcript?.closest<HTMLElement>('[data-pane="transcript"][data-pane-body]') ?? null;
}

/** The container holding the session's main transcript and composer across desktop, narrow, and standalone hosts. */
export function findTranscriptContainer(session: string, root: ParentNode): HTMLElement | null {
	const paneBody = findTranscriptPaneBody(session, root);
	if (paneBody !== null) return paneBody;
	const frame = findByDataAttr(root, "data-coding-session", session);
	if (frame !== null) {
		const narrowView = frame.querySelector<HTMLElement>('[data-coding-view="transcript"]');
		if (narrowView !== null) return narrowView;
		return frame;
	}
	return findByDataAttr(root, "data-transcript-session", session);
}

/** Finds the focusable chat prompt input inside `scope` (a transcript pane or session container). */
export function findPromptInput(scope: ParentNode): HTMLElement | null {
	const message = scope.querySelector<HTMLElement>("[data-composer-field] [data-message]");
	if (message !== null) {
		if (isDirectlyFocusableEditable(message)) return message;
		const nested = message.querySelector<HTMLElement>(
			'[contenteditable="true"], [contenteditable=""], textarea, [role="textbox"]',
		);
		if (nested !== null) return nested;
		return message;
	}
	return scope.querySelector<HTMLElement>(
		'[data-composer-field] [contenteditable="true"], [data-composer-field] [contenteditable=""], [data-composer-field] textarea, [data-composer-field] [role="textbox"]',
	);
}

function isDirectlyFocusableEditable(element: HTMLElement): boolean {
	const ce = element.getAttribute("contenteditable");
	if (ce === "true" || ce === "" || ce === "plaintext-only") return true;
	const tag = element.tagName.toLowerCase();
	return tag === "textarea" || tag === "input" || element.getAttribute("role") === "textbox";
}

/** Finds the transcript's scroll container inside `scope`. */
export function findTranscriptScroller(scope: ParentNode): HTMLElement | null {
	return scope.querySelector<HTMLElement>("[data-transcript-scroller]");
}

/** Whether the transcript can still show earlier rows: it offers them, or is fetching them. */
export function hasEarlierRows(scroller: ParentNode): boolean {
	return scroller.querySelector('[data-transcript-edge="more"], [data-transcript-edge="loading"]') !== null;
}

/** Scroll delta in pixels for PageUp / PageDown inside the transcript scroller. */
export function pageScrollDelta(direction: "up" | "down", clientHeight: number): number {
	const step = Math.max(120, Math.round(clientHeight * 0.85));
	return direction === "up" ? -step : step;
}

/** Scroll delta in pixels for ArrowUp at start / ArrowDown at end of the chat prompt (matches Chrome's native arrow step). */
export const ARROW_SCROLL_STEP = 40;

/** Whether the collapsed caret inside `prompt` is at the very beginning of the chatbox. */
export function isCaretAtStart(prompt: HTMLElement, selection: Selection | null): boolean {
	if (selection === null || !selection.isCollapsed || selection.rangeCount === 0) return false;
	const range = selection.getRangeAt(0);
	if (!prompt.contains(range.startContainer)) return false;
	const before = prompt.ownerDocument.createRange();
	before.setStart(prompt, 0);
	before.setEnd(range.startContainer, range.startOffset);
	if (before.toString().length > 0) return false;
	const fragment = before.cloneContents();
	return fragment.querySelector('img, br, [contenteditable="false"], [data-mention]') === null;
}

/** Whether the collapsed caret inside `prompt` is at the very end of the chatbox. */
export function isCaretAtEnd(prompt: HTMLElement, selection: Selection | null): boolean {
	if (selection === null || !selection.isCollapsed || selection.rangeCount === 0) return false;
	const range = selection.getRangeAt(0);
	if (!prompt.contains(range.endContainer)) return false;
	const after = prompt.ownerDocument.createRange();
	after.setStart(range.endContainer, range.endOffset);
	after.setEnd(prompt, prompt.childNodes.length);
	if (after.toString().length > 0) return false;
	const fragment = after.cloneContents();
	if (fragment.querySelector('img, [contenteditable="false"], [data-mention]') !== null) return false;
	// ContentEditable editors often keep a single trailing sentinel <br>; more than one means trailing blank lines.
	return fragment.querySelectorAll("br").length <= 1;
}

/** Breathing room kept above a jumped-to response's top edge inside the transcript scroller. */
export const RESPONSE_TOP_MARGIN = 16;

/** Pixel tolerance when deciding whether a response's start is already parked at the top margin. */
export const RESPONSE_JUMP_EPSILON = 8;

/**
 * Assistant response row elements in `scroller`, in DOM order from oldest (top) to newest (bottom).
 * Resolves to the enclosing `[data-row-key]` wrapper when present because `PlainList` applies
 * `content-visibility: auto` to `.row[data-seen]`, which causes descendants inside off-screen rows to report
 * a zeroed `getBoundingClientRect()` while the row wrapper itself keeps its real layout position.
 */
export function findAnswerElements(scroller: ParentNode): HTMLElement[] {
	const finals = [...scroller.querySelectorAll<HTMLElement>('[data-transcript-answer="final"]')];
	const items = finals.length > 0 ? finals : [...scroller.querySelectorAll<HTMLElement>("[data-transcript-answer]")];
	const seen = new Set<HTMLElement>();
	const rows: HTMLElement[] = [];
	for (const item of items) {
		const target = item.closest<HTMLElement>("[data-row-key]") ?? item;
		if (seen.has(target)) continue;
		seen.add(target);
		rows.push(target);
	}
	return rows;
}

/** How many pixels remain between the current scroll position and the very top of `scroller`. */
export function distanceFromTop(scroller: HTMLElement): number {
	if (typeof getComputedStyle === "function" && getComputedStyle(scroller).flexDirection === "column-reverse") {
		return Math.max(0, scroller.scrollHeight - scroller.clientHeight + scroller.scrollTop);
	}
	return Math.max(0, scroller.scrollTop);
}

/** How many pixels remain between the current scroll position and the very bottom of `scroller`. */
export function distanceFromBottom(scroller: HTMLElement): number {
	if (typeof getComputedStyle === "function" && getComputedStyle(scroller).flexDirection === "column-reverse") {
		return Math.max(0, -scroller.scrollTop);
	}
	return Math.max(0, scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight);
}

/** Decision for jumping between assistant responses in a transcript scroller. */
export type ResponseJump =
	| { readonly kind: "index"; readonly index: number; readonly delta: number }
	| { readonly kind: "end" }
	| { readonly kind: "none" };

/**
 * Picks the next scroll step from sorted visual offsets (`rect.top - scrollerTop - RESPONSE_TOP_MARGIN`):
 * - `"prev"`: jumps to the last response starting above the top margin (either the top of a long response
 *   currently scrolled partway through, or the preceding response once parked at the top).
 * - `"next"`: jumps to the first response starting below the top margin, or to `"end"` once past the last
 *   response (or when that response would already reach the bottom).
 */
export function pickResponseJump(
	offsets: readonly number[],
	remainingBottom: number,
	direction: "prev" | "next",
	epsilon: number = RESPONSE_JUMP_EPSILON,
): ResponseJump {
	if (direction === "prev") {
		for (let i = offsets.length - 1; i >= 0; i--) {
			const delta = offsets[i];
			if (delta !== undefined && delta < -epsilon) return { kind: "index", index: i, delta };
		}
		return { kind: "none" };
	}
	if (remainingBottom <= epsilon) return { kind: "none" };
	for (let i = 0; i < offsets.length; i++) {
		const delta = offsets[i];
		if (delta !== undefined && delta > epsilon) {
			if (delta >= remainingBottom - epsilon) return { kind: "end" };
			return { kind: "index", index: i, delta };
		}
	}
	return { kind: "end" };
}

/**
 * Scrolls `scroller` as a real reader gesture so `PlainList`'s `listenToReader` marks `gestured() === true`:
 * scrolling down to the end re-engages follow-the-end mode, and scrolling up near the top loads earlier rows.
 */
export function scrollTranscriptAsReader(
	scroller: HTMLElement,
	pane: ParentNode,
	delta: number,
	key: "PageUp" | "PageDown",
	behavior: ScrollBehavior = "instant",
): void {
	// Non-bubbling keydown directly on the scroller satisfies PlainList's passive `listenToReader` without
	// reaching window/document key dispatchers.
	scroller.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: false }));
	const before = distanceFromBottom(scroller);
	if (delta > 0 && before <= 1) {
		const toEnd = pane.querySelector<HTMLButtonElement>("[data-transcript-to-end][data-shown] button");
		toEnd?.click();
		return;
	}
	scroller.scrollBy({ top: delta, behavior });
}

/** Whether `target` is inside an interactive control (or the composer itself) within `paneBody`. */
export function isInteractiveTarget(target: Element | null, paneBody: Element): boolean {
	if (target === null) return false;
	const hit = target.closest(INTERACTIVE_SELECTOR);
	return hit !== null && paneBody.contains(hit);
}

/** Whether a suggestion/mention listbox is currently open, so PageUp/PageDown should stay with it. */
export function isAutocompleteOpen(target: Element, doc: Document): boolean {
	if (target.getAttribute("aria-expanded") === "true") return true;
	if (target.closest('[aria-expanded="true"]') !== null) return true;
	return doc.querySelector('[role="listbox"]') !== null;
}

/** Whether `active` is currently focused inside (or on the pane body of) the session's Terminals pane. */
export function isFocusInTerminalsPane(active: Element | null, frame: ParentNode | null): boolean {
	if (active === null || frame === null) return false;
	if (frame instanceof Node && !frame.contains(active)) return false;
	if (active.closest("[data-terminals-pane]") !== null) return true;
	const paneBody = active.closest("[data-pane-body]");
	if (paneBody !== null && paneBody.querySelector("[data-terminals-pane]") !== null) return true;
	return false;
}

/** The observed state of the session's Terminals pane DOM. */
export type TerminalPaneState =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "empty"; readonly newButton: HTMLButtonElement }
	| { readonly kind: "running"; readonly input: HTMLTextAreaElement }
	| { readonly kind: "ended" }
	| { readonly kind: "unavailable" };

/** Inspects the Terminals pane inside `frame` to decide whether to focus, auto-spawn, or wait. */
export function terminalPaneState(frame: ParentNode): TerminalPaneState {
	const pane = frame.querySelector("[data-terminals-pane]");
	if (pane === null) return { kind: "none" };
	if (pane.querySelector("[data-terminals-refused], [data-terminals-nowhere]") !== null) {
		return { kind: "unavailable" };
	}
	if (pane.querySelector("[data-terminals-empty]") !== null) {
		const button = pane.querySelector<HTMLButtonElement>("button[data-terminals-new]");
		if (button !== null && !button.disabled) return { kind: "empty", newButton: button };
		return { kind: "loading" };
	}
	const terminal = pane.querySelector<HTMLElement>("[data-terminal]");
	if (terminal !== null) {
		if (terminal.getAttribute("data-terminal-state") === "ended") return { kind: "ended" };
		const input = terminal.querySelector<HTMLTextAreaElement>("textarea[data-terminal-input]");
		if (input !== null) return { kind: "running", input };
	}
	return { kind: "loading" };
}
