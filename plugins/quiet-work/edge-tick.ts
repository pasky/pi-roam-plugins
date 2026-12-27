// Scrollbar edge tick overlay & jump-to-start helper for the latest final model response.
// Overlays a single clickable mint tick directly on the existing transcript scrollbar edge without adding a second track.

/** Minimum rendered tick height in CSS pixels so even a 1–2 line answer stays easy to spot and click. */
const MIN_TICK_PX = 10;

/** Extra scroll headroom (px) required before showing the edge tick; short non-scrolling chats stay completely clean. */
const SCROLLABLE_THRESHOLD_PX = 24;

/** Default overlay width when the platform uses zero-width overlay scrollbars. */
const OVERLAY_SCROLLBAR_RAIL_PX = 10;

/** Duration of the gentle arrival pulse after jumping to the start of the latest final answer. */
const PULSE_MS = 780;

export type TickGeometry = {
	readonly visible: boolean;
	readonly topPx: number;
	readonly heightPx: number;
};

/**
 * Computes the proportional pixel position and height of the latest final answer tick within a rail of `railHeight` px.
 * Pure helper so geometry edge cases (non-scrollable scrollers, tiny answers, clamped bounds) can be unit-tested cleanly.
 */
export function computeTickGeometry(input: {
	readonly scrollHeight: number;
	readonly clientHeight: number;
	readonly railHeight: number;
	readonly answerOffsetTop: number;
	readonly answerHeight: number;
}): TickGeometry {
	const { scrollHeight, clientHeight, railHeight, answerOffsetTop, answerHeight } = input;
	if (railHeight <= 0 || scrollHeight <= clientHeight + SCROLLABLE_THRESHOLD_PX || answerHeight <= 0) {
		return { visible: false, topPx: 0, heightPx: 0 };
	}
	const clampedTop = Math.max(0, Math.min(scrollHeight, answerOffsetTop));
	const clampedBottom = Math.max(clampedTop, Math.min(scrollHeight, answerOffsetTop + answerHeight));
	const rawTop = (clampedTop / scrollHeight) * railHeight;
	const rawHeight = ((clampedBottom - clampedTop) / scrollHeight) * railHeight;
	const heightPx = Math.min(railHeight, Math.max(MIN_TICK_PX, rawHeight));
	const topPx = Math.max(0, Math.min(railHeight - heightPx, rawTop));
	return { visible: true, topPx, heightPx };
}

/** Finds the latest committed final answer element inside `root` (`.content[data-selectable]` is always chronological). */
export function findLatestFinalAnswer(root: ParentNode): HTMLElement | null {
	const nodes = root.querySelectorAll<HTMLElement>('[data-transcript-answer="final"]');
	return nodes.length === 0 ? null : (nodes.item(nodes.length - 1) ?? null);
}

/**
 * Returns the measurable element for `answer`: the enclosing `[data-row-key]` wrapper when present, because
 * `PlainList` sets `content-visibility: auto` on `.row[data-seen]` — descendants inside off-screen rows can report
 * zeroed `getBoundingClientRect()` while the row wrapper keeps its real layout geometry.
 */
export function answerMeasureTarget(answer: HTMLElement): HTMLElement {
	return answer.closest<HTMLElement>("[data-row-key]") ?? answer;
}

/** Smoothly scrolls `answer` to the top of its transcript viewport and plays a subtle arrival pulse. */
export function jumpToAnswerStart(answer: HTMLElement): void {
	const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	answerMeasureTarget(answer).scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
	delete answer.dataset.paskyJumpPulse;
	// Force reflow so repeated jumps retrigger the CSS keyframe animation.
	void answer.offsetWidth;
	answer.dataset.paskyJumpPulse = "";
	window.setTimeout(() => {
		delete answer.dataset.paskyJumpPulse;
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
	jumpToAnswerStart(chosen);
	return true;
}

type ScrollerAttachment = {
	readonly rail: HTMLDivElement;
	readonly tick: HTMLButtonElement;
	readonly cleanup: () => void;
};

/**
 * Watches the document for transcript scrollers (`[data-transcript-scroller]`) and keeps a single unobtrusive
 * scrollbar-edge tick synced with each scroller's latest final answer. Returns a teardown function.
 */
export function observeTranscriptEdgeTicks(options: { readonly label: string }): () => void {
	const attached = new Map<HTMLElement, ScrollerAttachment>();

	const attachScroller = (scroller: HTMLElement) => {
		if (attached.has(scroller)) return;
		const host = scroller.parentElement;
		if (host === null) return;

		const rail = document.createElement("div");
		rail.dataset.paskyEdgeTickRail = "";
		rail.setAttribute("aria-hidden", "true");

		const tick = document.createElement("button");
		tick.type = "button";
		tick.dataset.paskyEdgeTick = "latest";
		tick.setAttribute("aria-label", options.label);
		tick.title = options.label;
		tick.hidden = true;
		rail.append(tick);
		host.append(rail);

		let rafId = 0;

		const update = () => {
			rafId = 0;
			if (!scroller.isConnected) return;
			const content = scroller.querySelector<HTMLElement>("[data-selectable]");
			const latest = content === null ? null : findLatestFinalAnswer(content);
			if (content === null || latest === null) {
				tick.hidden = true;
				return;
			}

			// Align directly over the native scrollbar track when present, or flush on the right edge for overlay scrollbars.
			const scrollbarWidth = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
			rail.style.width = `${scrollbarWidth > 0 ? scrollbarWidth : OVERLAY_SCROLLBAR_RAIL_PX}px`;

			const contentRect = content.getBoundingClientRect();
			const latestRect = answerMeasureTarget(latest).getBoundingClientRect();
			const geo = computeTickGeometry({
				scrollHeight: scroller.scrollHeight,
				clientHeight: scroller.clientHeight,
				railHeight: rail.clientHeight,
				answerOffsetTop: latestRect.top - contentRect.top,
				answerHeight: latestRect.height,
			});

			if (!geo.visible) {
				tick.hidden = true;
				return;
			}

			tick.hidden = false;
			tick.style.top = `${geo.topPx.toFixed(1)}px`;
			tick.style.height = `${geo.heightPx.toFixed(1)}px`;
		};

		const schedule = () => {
			if (rafId === 0) rafId = window.requestAnimationFrame(update);
		};

		const onPointerDown = (event: PointerEvent) => {
			// Keep focus in the composer when clicking the tick.
			event.preventDefault();
		};
		const onClick = () => {
			const latest = findLatestFinalAnswer(scroller);
			if (latest !== null) jumpToAnswerStart(latest);
		};

		tick.addEventListener("pointerdown", onPointerDown);
		tick.addEventListener("click", onClick);

		const resizeObserver = new ResizeObserver(schedule);
		resizeObserver.observe(scroller);
		const content = scroller.querySelector<HTMLElement>("[data-selectable]");
		if (content !== null) resizeObserver.observe(content);

		const mutationObserver = new MutationObserver(schedule);
		mutationObserver.observe(scroller, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-transcript-answer"],
		});

		schedule();

		attached.set(scroller, {
			rail,
			tick,
			cleanup: () => {
				if (rafId !== 0) window.cancelAnimationFrame(rafId);
				tick.removeEventListener("pointerdown", onPointerDown);
				tick.removeEventListener("click", onClick);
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
