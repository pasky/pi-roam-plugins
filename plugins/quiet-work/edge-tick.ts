// Scrollbar edge ticks overlay & jump-to-start helper for transcript responses and user messages.
// Overlays clickable ticks directly on the existing transcript scrollbar track (zero extra scrollbar):
// - Elanor Mint bars for final assistant responses (`[data-transcript-answer="final"]`)
// - Soft blue bars for intermediate assistant responses (`[data-transcript-answer="note"]`)
// - Subtle neutral ticks for user messages (`[data-transcript-user]`)

/** Minimum rendered tick height in CSS pixels for assistant responses so short answers stay easy to spot and click. */
const MIN_ANSWER_TICK_PX = 6;

/** Fixed height in CSS pixels for user message landmark ticks. */
const USER_TICK_PX = 3;

/** Extra scroll headroom (px) required before showing ticks; short non-scrolling chats stay completely clean. */
const SCROLLABLE_THRESHOLD_PX = 24;

/** Default overlay width when the platform uses zero-width overlay scrollbars. */
const OVERLAY_SCROLLBAR_RAIL_PX = 10;

/** Inset at top and bottom of the scrollbar track in CSS pixels. */
const RAIL_INSET_PX = 4;

/** Duration of the gentle arrival pulse after jumping to a response. */
const PULSE_MS = 780;

export type TickKind = "final" | "note" | "user";

export type TickSpec = {
	readonly kind: TickKind;
	readonly topPx: number;
	readonly heightPx: number;
};

export type TickGeometry = {
	readonly visible: boolean;
	readonly topPx: number;
	readonly heightPx: number;
};

/**
 * Computes the proportional pixel position and height of one tick within a rail of `railHeight` px.
 * Pure helper so geometry edge cases (non-scrollable scrollers, tiny answers, clamped bounds) can be unit-tested cleanly.
 */
export function computeTickGeometry(input: {
	readonly kind?: TickKind;
	readonly scrollHeight: number;
	readonly clientHeight: number;
	readonly railHeight: number;
	readonly itemOffsetTop: number;
	readonly itemHeight: number;
}): TickGeometry {
	const { kind = "final", scrollHeight, clientHeight, railHeight, itemOffsetTop, itemHeight } = input;
	if (railHeight <= 0 || scrollHeight <= clientHeight + SCROLLABLE_THRESHOLD_PX || itemHeight <= 0) {
		return { visible: false, topPx: 0, heightPx: 0 };
	}
	const clampedTop = Math.max(0, Math.min(scrollHeight, itemOffsetTop));
	const clampedBottom = Math.max(clampedTop, Math.min(scrollHeight, itemOffsetTop + itemHeight));
	const rawTop = (clampedTop / scrollHeight) * railHeight;
	const heightPx =
		kind === "user"
			? Math.min(railHeight, USER_TICK_PX)
			: Math.min(
					railHeight,
					Math.max(MIN_ANSWER_TICK_PX, ((clampedBottom - clampedTop) / scrollHeight) * railHeight),
				);
	const topPx = Math.max(0, Math.min(railHeight - heightPx, rawTop));
	return { visible: true, topPx, heightPx };
}

/**
 * Returns the measurable element for a transcript item: the enclosing `[data-row-key]` wrapper when present, because
 * `PlainList` sets `content-visibility: auto` on `.row[data-seen]` — descendants inside off-screen rows can report
 * zeroed `getBoundingClientRect()` while the row wrapper keeps its real layout geometry.
 */
export function rowMeasureTarget(element: HTMLElement): HTMLElement {
	return element.closest<HTMLElement>("[data-row-key]") ?? element;
}

/** Finds the latest committed final answer element inside `root` (`.content[data-selectable]` is always chronological). */
export function findLatestFinalAnswer(root: ParentNode): HTMLElement | null {
	const nodes = root.querySelectorAll<HTMLElement>('[data-transcript-answer="final"]');
	return nodes.length === 0 ? null : (nodes.item(nodes.length - 1) ?? null);
}

/** Smoothly scrolls `target` to the top of its transcript viewport and plays a subtle arrival pulse. */
export function jumpToTargetStart(target: HTMLElement): void {
	const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	rowMeasureTarget(target).scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
	delete target.dataset.paskyJumpPulse;
	void target.offsetWidth;
	target.dataset.paskyJumpPulse = "";
	window.setTimeout(() => {
		delete target.dataset.paskyJumpPulse;
	}, PULSE_MS);
}

/** Finds the visible transcript scroller and jumps to the start of its latest final answer. Returns whether one was found. */
export function jumpToVisibleLastAnswer(doc: Document = document): boolean {
	const scrollers = doc.querySelectorAll<HTMLElement>("[data-transcript-scroller]");
	let chosen: HTMLElement | null = null;
	for (const scroller of scrollers) {
		if (scroller.clientHeight === 0 || scroller.clientWidth === 0) continue;
		const latest = findLatestFinalAnswer(scroller);
		if (latest !== null) chosen = latest;
	}
	if (chosen === null) return false;
	jumpToTargetStart(chosen);
	return true;
}

type TickLabels = {
	readonly final: string;
	readonly note: string;
	readonly user: string;
};

type ScrollerAttachment = {
	readonly rail: HTMLDivElement;
	readonly cleanup: () => void;
};

/**
 * Computes an element's vertical offset in `content`'s scrollable coordinate space (`0` .. `scrollHeight`),
 * matching how the native scrollbar thumb maps positions even when the scroller is scrolled or `data-reversed`.
 */
function measureInScrollSpace(
	content: HTMLElement,
	target: HTMLElement,
): { readonly offsetTop: number; readonly height: number } {
	const contentRect = content.getBoundingClientRect();
	const rowRect = rowMeasureTarget(target).getBoundingClientRect();
	// Distance from top of content (`scrollTop = 0`) to top of row, regardless of current scroll position.
	const offsetTop = rowRect.top - contentRect.top;
	return { offsetTop, height: rowRect.height };
}

/**
 * Watches the document for transcript scrollers (`[data-transcript-scroller]`) and keeps clickable scrollbar-edge ticks
 * synced for all assistant responses (final + intermediate notes) and user messages. Returns a teardown function.
 */
export function observeTranscriptEdgeTicks(labels: TickLabels): () => void {
	const attached = new Map<HTMLElement, ScrollerAttachment>();

	const attachScroller = (scroller: HTMLElement) => {
		if (attached.has(scroller)) return;
		const host = scroller.parentElement;
		if (host === null) return;

		const rail = document.createElement("div");
		rail.dataset.paskyEdgeTickRail = "";
		rail.setAttribute("aria-hidden", "true");
		host.append(rail);

		let rafId = 0;
		let lastSignature = "";

		const update = () => {
			rafId = 0;
			if (!scroller.isConnected) return;
			const content = scroller.querySelector<HTMLElement>("[data-selectable]");
			if (content === null) {
				if (lastSignature !== "") {
					lastSignature = "";
					rail.replaceChildren();
				}
				return;
			}

			// Align the overlay rail strictly to the scroller's exact vertical bounds and native scrollbar width.
			const scrollbarWidth = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
			const railTop = scroller.offsetTop + RAIL_INSET_PX;
			const railHeight = Math.max(0, scroller.clientHeight - RAIL_INSET_PX * 2);
			rail.style.top = `${railTop}px`;
			rail.style.height = `${railHeight}px`;
			rail.style.width = `${scrollbarWidth > 0 ? scrollbarWidth : OVERLAY_SCROLLBAR_RAIL_PX}px`;

			const scrollHeight = Math.max(scroller.scrollHeight, content.scrollHeight);
			const clientHeight = scroller.clientHeight;
			if (railHeight <= 0 || scrollHeight <= clientHeight + SCROLLABLE_THRESHOLD_PX) {
				if (lastSignature !== "") {
					lastSignature = "";
					rail.replaceChildren();
				}
				return;
			}

			const items = content.querySelectorAll<HTMLElement>(
				'[data-transcript-answer="final"], [data-transcript-answer="note"], [data-transcript-user]',
			);
			const planned: Array<{
				readonly el: HTMLElement;
				readonly kind: TickKind;
				readonly top: string;
				readonly height: string;
			}> = [];
			const sigParts: string[] = [`${railTop}:${railHeight}:${scrollHeight}`];

			for (const el of items) {
				const answerKind = el.getAttribute("data-transcript-answer");
				const kind: TickKind = answerKind === "final" ? "final" : answerKind === "note" ? "note" : "user";
				const { offsetTop, height } = measureInScrollSpace(content, el);
				const geo = computeTickGeometry({
					kind,
					scrollHeight,
					clientHeight,
					railHeight,
					itemOffsetTop: offsetTop,
					itemHeight: height,
				});
				if (!geo.visible) continue;
				const topStr = geo.topPx.toFixed(1);
				const heightStr = geo.heightPx.toFixed(1);
				planned.push({ el, kind, top: topStr, height: heightStr });
				sigParts.push(`${kind}:${topStr}:${heightStr}`);
			}

			const signature = sigParts.join("|");
			if (signature === lastSignature) return;
			lastSignature = signature;

			const fragment = document.createDocumentFragment();
			for (const { el, kind, top, height } of planned) {
				const tick = document.createElement("button");
				tick.type = "button";
				tick.dataset.paskyEdgeTick = kind;
				tick.setAttribute("aria-label", labels[kind]);
				tick.title = labels[kind];
				tick.style.top = `${top}px`;
				tick.style.height = `${height}px`;
				tick.addEventListener("pointerdown", (event) => {
					event.preventDefault();
				});
				tick.addEventListener("click", () => {
					jumpToTargetStart(el);
				});
				fragment.append(tick);
			}

			rail.replaceChildren(fragment);
		};

		const schedule = () => {
			if (rafId === 0) rafId = window.requestAnimationFrame(update);
		};

		// Listen to scroll too because PlainList's `content-visibility: auto` refines row heights and scrollHeight while scrolling.
		scroller.addEventListener("scroll", schedule, { passive: true });

		const resizeObserver = new ResizeObserver(schedule);
		resizeObserver.observe(scroller);
		const content = scroller.querySelector<HTMLElement>("[data-selectable]");
		if (content !== null) resizeObserver.observe(content);

		const mutationObserver = new MutationObserver(schedule);
		mutationObserver.observe(scroller, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-transcript-answer", "data-transcript-user"],
		});

		schedule();

		attached.set(scroller, {
			rail,
			cleanup: () => {
				if (rafId !== 0) window.cancelAnimationFrame(rafId);
				scroller.removeEventListener("scroll", schedule);
				resizeObserver.disconnect();
				mutationObserver.disconnect();
				rail.remove();
			},
		});
	};

	const sync = () => {
		const present = new Set(document.querySelectorAll<HTMLElement>("[data-transcript-scroller]"));
		for (const [scroller, entry] of attached) {
			if (!present.has(scroller) || !scroller.isConnected) {
				entry.cleanup();
				attached.delete(scroller);
			}
		}
		for (const scroller of present) attachScroller(scroller);
	};

	sync();

	const rootObserver = new MutationObserver(sync);
	rootObserver.observe(document.body, { childList: true, subtree: true });

	return () => {
		rootObserver.disconnect();
		for (const entry of attached.values()) entry.cleanup();
		attached.clear();
	};
}
