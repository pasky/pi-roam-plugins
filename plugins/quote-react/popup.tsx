// Selection-triggered inline reaction popup mounted via ComposerParts (`slot: "below"`).
// Pairs with its enclosing conversation's transcript scroller and appends `> [quote]\n[reaction]\n`
// directly to the composer draft via Elanor's `Composer.useActions()`.

import { Composer, type ComposerChip } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	appendPlan,
	type BoxRect,
	computePopupPlacement,
	DEFAULT_MAX_QUOTE_LENGTH,
	ellipsizeMiddle,
	formatReactionBlock,
	normalizeQuote,
	type PopupPlacement,
} from "./format.ts";
import { messages } from "./messages.ts";
import "./quote-react.css";

/** Name used in the CSS Custom Highlight Registry (`::highlight(pasky-quote-react)`). */
const HIGHLIGHT_NAME = "pasky-quote-react";

/** Initial popup height estimate before the first real DOM measurement. */
const INITIAL_POPUP_HEIGHT = 124;
/** The same for the top of its first quoted line's capitals, from its top. */
const INITIAL_QUOTE_CAP_TOP = 21;

/** Right-edge scrollbar hit zone inside the scroller (clicking it shouldn't dismiss an active reaction). */
const SCROLLBAR_HIT_ZONE = 22;

type ActiveSelection = {
	readonly quote: string;
	readonly preview: string;
	readonly range: Range;
	readonly placement: PopupPlacement;
};

/** Whether the device is touch-only (no fine pointer), where native mobile selection toolbars take precedence. */
function isTouchOnlyDevice(): boolean {
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
	return window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
}

/** Whether `element` is an editable input or contenteditable surface. */
function isEditableElement(element: Element | null): boolean {
	if (element === null) return false;
	const tag = element.tagName.toLowerCase();
	if (tag === "input" || tag === "textarea" || tag === "select") return true;
	const ce = element.getAttribute("contenteditable");
	if (ce === "true" || ce === "" || ce === "plaintext-only") return true;
	return (
		element.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]') !== null
	);
}

/** Whether `node` lies inside an editable control or our own popup. */
function isInsideExcludedNode(node: Node): boolean {
	const element = node instanceof Element ? node : node.parentElement;
	if (element === null) return false;
	if (element.closest("[data-pasky-quote-react-popup], [data-composer-field]") !== null) return true;
	return isEditableElement(element);
}

/** Finds the conversation pane wrapping this composer's anchor. */
function findPairedPane(anchor: HTMLElement | null): HTMLElement | null {
	return (
		anchor?.closest<HTMLElement>(
			"[data-subagents-pane], [data-pane-body], [data-coding-view], [data-transcript-session]",
		) ?? null
	);
}

/** Scrolls the pane's chat input to its end. The prompt itself never scrolls: Elanor's scroll area around it does. */
function scrollPromptToBottom(pane: HTMLElement | null): void {
	const field = pane?.querySelector<HTMLElement>("[data-composer-field]");
	let element = field?.querySelector<HTMLElement>("[data-message]")?.parentElement;
	while (element && field?.contains(element)) {
		if (element.scrollHeight > element.clientHeight && getComputedStyle(element).overflowY !== "visible") {
			element.scrollTop = element.scrollHeight;
			return;
		}
		element = element.parentElement;
	}
}

/** Reads the visible bounding box of `range`, returning `null` if degenerate. */
function getRangeBox(range: Range): BoxRect | null {
	const rect = range.getBoundingClientRect();
	if (rect.width > 0 || rect.height > 0) return rect;
	const rects = range.getClientRects();
	for (let i = 0; i < rects.length; i += 1) {
		const item = rects[i];
		if (item !== undefined && (item.width > 0 || item.height > 0)) return item;
	}
	return null;
}

/** `y` on the screen's nearest pixel, where the browser draws a baseline. */
const snapped = (y: number) => Math.round(y * window.devicePixelRatio) / window.devicePixelRatio;

let measuring: CanvasRenderingContext2D | null = null;

/** The top of the capitals in a line of `element`'s text whose client rect is `line`: the rect starts at the font's ascent. */
function capTopOf(line: DOMRect, element: Element): number {
	measuring ??= document.createElement("canvas").getContext("2d");
	if (measuring === null) return line.top;
	const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element);
	const font = (size: string) => `${fontStyle} ${fontWeight} ${size} ${fontFamily}`;
	measuring.font = font(fontSize);
	const ascent = measuring.measureText("H").fontBoundingBoxAscent;
	// Measured large: at the text's own size the browser rounds a glyph's height to whole pixels.
	measuring.font = font("1000px");
	const capHeight = (measuring.measureText("H").actualBoundingBoxAscent / 1000) * Number.parseFloat(fontSize);
	return snapped(line.top + ascent) - capHeight;
}

/**
 * The top of the capitals in the first line of text in `range`. The range's own rects won't do: they include the whole boxes of
 * the lists and paragraphs it covers.
 */
function firstCapTop(range: Range): number | null {
	const root = range.commonAncestorContainer;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = root instanceof Text ? root : walker.nextNode(); node !== null; node = walker.nextNode()) {
		if (!range.intersectsNode(node) || node.parentElement === null) continue;
		const text = node.textContent ?? "";
		const start = node === range.startContainer ? range.startOffset : 0;
		const end = node === range.endContainer ? range.endOffset : text.length;
		const selected = text.slice(start, end);
		if (selected.trim() === "" || getComputedStyle(node.parentElement).userSelect === "none") continue;
		const part = document.createRange();
		part.setStart(node, start + selected.search(/\S/));
		part.setEnd(node, end);
		const line = [...part.getClientRects()].find((rect) => rect.width > 0);
		if (line !== undefined) return capTopOf(line, node.parentElement);
	}
	return null;
}

/** The top of the capitals in `popup`'s first quoted line, from its top. */
function quoteCapTop(popup: HTMLElement | null): number {
	const quote = popup?.querySelector("[data-pasky-quote-react-preview]");
	if (popup === null || quote == null) return INITIAL_QUOTE_CAP_TOP;
	const range = document.createRange();
	range.selectNodeContents(quote);
	const line = range.getClientRects()[0];
	if (line === undefined) return INITIAL_QUOTE_CAP_TOP;
	return capTopOf(line, quote) - snapped(popup.getBoundingClientRect().top);
}

/** Safely registers a CSS Custom Highlight for `range`, returning the created Highlight instance (if supported). */
function applyCustomHighlight(range: Range): Highlight | null {
	try {
		if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return null;
		const highlight = new Highlight(range);
		CSS.highlights.set(HIGHLIGHT_NAME, highlight);
		return highlight;
	} catch {
		return null;
	}
}

/** Clears our CSS Custom Highlight only if `expected` is still the active entry. */
function clearCustomHighlight(expected: Highlight | null): void {
	if (expected === null) return;
	try {
		if (typeof CSS !== "undefined" && "highlights" in CSS && CSS.highlights.get(HIGHLIGHT_NAME) === expected) {
			CSS.highlights.delete(HIGHLIGHT_NAME);
		}
	} catch {
		// Ignore environments without full CSS Highlight API support.
	}
}

/** Mounted in the composer's `below` slot; no-ops outside an active session. */
export function QuoteReactPart({ where }: ComposerButtonProps) {
	if (where.session === undefined) return null;
	return <QuoteReactController />;
}

function QuoteReactController() {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ComposerChip>();

	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const popupRef = useRef<HTMLDivElement | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	const [active, setActive] = useState<ActiveSelection | null>(null);
	const [reaction, setReaction] = useState("");
	const [focused, setFocused] = useState(false);

	const activeRef = useRef<ActiveSelection | null>(null);
	activeRef.current = active;
	const focusedRef = useRef(false);
	focusedRef.current = focused;
	const reactionRef = useRef("");
	reactionRef.current = reaction;

	const pointerDownInScrollerRef = useRef(false);
	const pointerDownInPopupRef = useRef(false);
	const highlightRef = useRef<Highlight | null>(null);
	const pendingCaretEndRef = useRef(false);

	const getScroller = useCallback((): HTMLElement | null => {
		const pane = findPairedPane(anchorRef.current);
		return pane?.querySelector<HTMLElement>("[data-transcript-scroller]") ?? null;
	}, []);

	const close = useCallback(() => {
		clearCustomHighlight(highlightRef.current);
		highlightRef.current = null;
		setActive(null);
		setReaction("");
		setFocused(false);
	}, []);

	const measurePlacement = useCallback((range: Range, scroller: HTMLElement): PopupPlacement | null => {
		const selectionBox = getRangeBox(range);
		if (selectionBox === null) return null;
		const scrollerRect = scroller.getBoundingClientRect();
		if (scrollerRect.width <= 0 || scrollerRect.height <= 0) return null;
		const columnEl = scroller.querySelector<HTMLElement>("[data-selectable]");
		const columnRect = columnEl?.getBoundingClientRect() ?? null;
		const popupHeight = popupRef.current?.offsetHeight || INITIAL_POPUP_HEIGHT;
		const placement = computePopupPlacement({
			selection: selectionBox,
			scroller: scrollerRect,
			column: columnRect,
			viewportWidth: window.innerWidth,
			viewportHeight: window.innerHeight,
			popupHeight,
			selectionCapTop: firstCapTop(range) ?? selectionBox.top,
			quoteCapTop: quoteCapTop(popupRef.current),
		});
		return { ...placement, top: snapped(placement.top) };
	}, []);

	const isPopupActive = useCallback((): boolean => {
		const popup = popupRef.current;
		if (popup === null) return false;
		return focusedRef.current || pointerDownInPopupRef.current || popup.contains(document.activeElement);
	}, []);

	const syncFromSelection = useCallback(() => {
		if (isTouchOnlyDevice()) return;
		const scroller = getScroller();
		if (scroller === null) {
			if (activeRef.current !== null) close();
			return;
		}
		const selection = window.getSelection();
		if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
			if (activeRef.current !== null && !isPopupActive()) {
				close();
			}
			return;
		}
		const range = selection.getRangeAt(0);
		if (
			!scroller.contains(range.startContainer) ||
			!scroller.contains(range.endContainer) ||
			isInsideExcludedNode(range.startContainer) ||
			isInsideExcludedNode(range.endContainer)
		) {
			if (activeRef.current !== null && !isPopupActive()) {
				close();
			}
			return;
		}
		const quote = normalizeQuote(selection.toString());
		if (quote.length === 0) {
			if (activeRef.current !== null && !isPopupActive()) {
				close();
			}
			return;
		}
		const cloned = range.cloneRange();
		const placement = measurePlacement(cloned, scroller);
		if (placement === null) return;
		const preview = ellipsizeMiddle(quote, DEFAULT_MAX_QUOTE_LENGTH);

		const prev = activeRef.current;
		if (prev !== null && prev.quote !== quote) {
			setReaction("");
		}
		setActive({ quote, preview, range: cloned, placement });
	}, [close, getScroller, isPopupActive, measurePlacement]);

	// Keep CSS custom highlight active while focused inside the popup (after browser clears native selection).
	useEffect(() => {
		clearCustomHighlight(highlightRef.current);
		highlightRef.current = null;
		if (
			active !== null &&
			focused &&
			active.range.startContainer.isConnected &&
			active.range.endContainer.isConnected
		) {
			highlightRef.current = applyCustomHighlight(active.range);
		}
		return () => {
			clearCustomHighlight(highlightRef.current);
			highlightRef.current = null;
		};
	}, [active, focused]);

	// Auto-grow textarea height as the reaction text changes, and re-clamp popup vertical position.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `reaction` drives textarea scrollHeight and popup re-clamping.
	useLayoutEffect(() => {
		const textarea = textareaRef.current;
		if (textarea !== null) {
			textarea.style.height = "auto";
			textarea.style.height = `${textarea.scrollHeight}px`;
			if (pendingCaretEndRef.current) {
				pendingCaretEndRef.current = false;
				const end = textarea.value.length;
				textarea.setSelectionRange(end, end);
			}
		}
		const current = activeRef.current;
		const scroller = getScroller();
		if (current === null || scroller === null) return;
		if (!current.range.startContainer.isConnected || !current.range.endContainer.isConnected) return;
		const next = measurePlacement(current.range, scroller);
		if (
			next !== null &&
			(next.top !== current.placement.top ||
				next.left !== current.placement.left ||
				next.width !== current.placement.width ||
				next.placement !== current.placement.placement)
		) {
			setActive((prev) => (prev === null ? null : { ...prev, placement: next }));
		}
	}, [reaction, active?.quote, getScroller, measurePlacement]);

	// Document/window selection, pointer, and type-to-capture listeners.
	useEffect(() => {
		let raf: number | null = null;
		const scheduleSync = () => {
			if (raf !== null) cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => {
				raf = null;
				syncFromSelection();
			});
		};

		const onPointerDown = (event: PointerEvent) => {
			const target = event.target instanceof Node ? event.target : null;
			if (target !== null && popupRef.current?.contains(target)) {
				pointerDownInPopupRef.current = true;
				return;
			}
			pointerDownInPopupRef.current = false;
			const scroller = getScroller();
			const inScroller = scroller !== null && target !== null && scroller.contains(target);
			pointerDownInScrollerRef.current = inScroller;

			if (activeRef.current !== null) {
				// Clicking the scroller's scrollbar track/thumb shouldn't drop an active reaction.
				if (
					scroller !== null &&
					event.target === scroller &&
					event.clientX >= scroller.getBoundingClientRect().right - SCROLLBAR_HIT_ZONE
				) {
					return;
				}
				close();
			}
		};

		const onPointerUp = () => {
			const wasInScroller = pointerDownInScrollerRef.current;
			pointerDownInScrollerRef.current = false;
			pointerDownInPopupRef.current = false;
			if (wasInScroller) {
				scheduleSync();
			}
		};

		const onSelectionChange = () => {
			if (pointerDownInScrollerRef.current || isPopupActive()) return;
			scheduleSync();
		};

		const onKeyUp = (event: KeyboardEvent) => {
			if (event.shiftKey || event.key.startsWith("Arrow")) {
				if (isPopupActive()) return;
				scheduleSync();
			}
		};

		const onKeyDown = (event: KeyboardEvent) => {
			const current = activeRef.current;
			if (current === null) return;
			if (popupRef.current?.contains(document.activeElement)) return;

			if (event.key === "Escape") {
				event.preventDefault();
				close();
				return;
			}

			// Type-to-capture: let unmodified printable characters immediately start typing a reaction
			// while keeping Ctrl+C / Cmd+C (and any other modified shortcuts) completely native.
			if (event.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
			if (isEditableElement(document.activeElement)) return;
			if (document.querySelector('[role="dialog"], [role="alertdialog"], [data-command-menu]') !== null) return;

			const textarea = textareaRef.current;
			if (textarea === null) return;

			if (event.key === "Dead") {
				setFocused(true);
				textarea.focus({ preventScroll: true });
				return;
			}
			if (event.key.length === 1 && event.key !== " ") {
				event.preventDefault();
				pendingCaretEndRef.current = true;
				setFocused(true);
				setReaction((prev) => prev + event.key);
				textarea.focus({ preventScroll: true });
			}
		};

		window.addEventListener("pointerdown", onPointerDown, { capture: true });
		window.addEventListener("pointerup", onPointerUp, { capture: true });
		window.addEventListener("pointercancel", onPointerUp, { capture: true });
		document.addEventListener("selectionchange", onSelectionChange);
		document.addEventListener("keyup", onKeyUp);
		document.addEventListener("keydown", onKeyDown, { capture: true });

		return () => {
			if (raf !== null) cancelAnimationFrame(raf);
			window.removeEventListener("pointerdown", onPointerDown, { capture: true });
			window.removeEventListener("pointerup", onPointerUp, { capture: true });
			window.removeEventListener("pointercancel", onPointerUp, { capture: true });
			document.removeEventListener("selectionchange", onSelectionChange);
			document.removeEventListener("keyup", onKeyUp);
			document.removeEventListener("keydown", onKeyDown, { capture: true });
		};
	}, [close, getScroller, isPopupActive, syncFromSelection]);

	const isOpen = active !== null;

	// Reposition on transcript scroll or window resize while the popup is open.
	useEffect(() => {
		if (!isOpen) return;
		const scroller = getScroller();
		if (scroller === null) return;

		let raf: number | null = null;
		const update = () => {
			if (raf !== null) return;
			raf = requestAnimationFrame(() => {
				raf = null;
				const current = activeRef.current;
				if (current === null) return;
				if (!current.range.startContainer.isConnected || !current.range.endContainer.isConnected) {
					close();
					return;
				}
				const selBox = getRangeBox(current.range);
				const scrollerRect = scroller.getBoundingClientRect();
				if (selBox === null) {
					if (!focusedRef.current) close();
					return;
				}
				// If user scrolls past the highlight without typing in the popup, dismiss cleanly.
				if (!focusedRef.current && (selBox.bottom < scrollerRect.top || selBox.top > scrollerRect.bottom)) {
					close();
					return;
				}
				const next = measurePlacement(current.range, scroller);
				if (next !== null) {
					setActive((prev) => (prev === null ? null : { ...prev, placement: next }));
				}
			});
		};

		scroller.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update, { passive: true });
		return () => {
			if (raf !== null) cancelAnimationFrame(raf);
			scroller.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
		};
	}, [isOpen, close, getScroller, measurePlacement]);

	const submit = useCallback(() => {
		const current = activeRef.current;
		const body = reactionRef.current.trim();
		if (current === null || body.length === 0) return;

		const block = formatReactionBlock(current.quote, body, DEFAULT_MAX_QUOTE_LENGTH);
		const draft = actions.getValue();
		const plan = appendPlan(draft);

		if (plan.replaceWhitespaceLength !== null) {
			actions.insert(block, { at: { start: 0, end: plan.replaceWhitespaceLength } });
		} else {
			actions.insert(`${plan.prefix}${block}`, { at: "end" });
		}

		// Scroll the paired composer field to the bottom so the appended reaction is visible immediately,
		// and return focus to the end of the chat input so the user can submit or keep typing right away.
		const pane = findPairedPane(anchorRef.current);
		window.getSelection()?.removeAllRanges();
		close();
		actions.focus({ at: "end" });
		requestAnimationFrame(() => {
			scrollPromptToBottom(pane);
		});
	}, [actions, close]);

	const onTextareaKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
			const native = event.nativeEvent;
			if (native.isComposing || native.keyCode === 229) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				close();
				actions.focus({ at: "caret" });
				return;
			}
			if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
				event.preventDefault();
				event.stopPropagation();
				submit();
			}
		},
		[actions, close, submit],
	);

	const canSubmit = reaction.trim().length > 0;

	const onPopupMouseDown = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
		const target = event.target instanceof Element ? event.target : null;
		// Clicking anywhere on the card outside the textarea or submit button focuses the textarea smoothly
		// without collapsing into an unfocused state.
		if (target !== null && target.closest("textarea, button") === null) {
			event.preventDefault();
			textareaRef.current?.focus({ preventScroll: true });
		}
	}, []);

	const popup =
		active === null ? null : (
			// biome-ignore lint/a11y/noStaticElementInteractions: container forwards card-background mousedowns to its textarea.
			<div
				className="pasky-quote-react-popup"
				data-pasky-quote-react-popup=""
				data-placement={active.placement.placement}
				onMouseDown={onPopupMouseDown}
				ref={popupRef}
				style={{
					left: `${active.placement.left}px`,
					top: `${active.placement.top}px`,
					width: `${active.placement.width}px`,
				}}
			>
				<p className="pasky-quote-react-quote" data-pasky-quote-react-preview="">
					{active.preview}
				</p>
				<textarea
					aria-label={t("ariaLabel")}
					className="pasky-quote-react-input"
					data-pasky-quote-react-input=""
					onBlur={() => setFocused(false)}
					onChange={(event) => setReaction(event.target.value)}
					onFocus={() => setFocused(true)}
					onKeyDown={onTextareaKeyDown}
					placeholder={t("placeholder")}
					ref={textareaRef}
					rows={1}
					value={reaction}
				/>
				<div className="pasky-quote-react-foot">
					<span className="pasky-quote-react-hint">{focused ? t("hintFocused") : t("hintType")}</span>
					<button
						aria-label={t("appendButton")}
						className="pasky-quote-react-submit"
						data-pasky-quote-react-submit=""
						disabled={!canSubmit}
						onClick={submit}
						onMouseDown={(event) => event.preventDefault()}
						type="button"
					>
						↵
					</button>
				</div>
			</div>
		);

	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" data-pasky-quote-react-anchor="" hidden ref={anchorRef} />
			{popup === null ? null : createPortal(popup, document.body)}
		</>
	);
}
