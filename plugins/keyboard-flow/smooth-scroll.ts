// Accumulating smooth scroller matching native viewport arrow/page scrolling:
// unlike repeated `scrollBy({ behavior: "smooth" })` calls (which restart Chrome's ease-in curve
// from the current scrollTop on every key repeat and crawl when held), this accumulates relative
// deltas into `#remaining` and eases them out every animation frame. Because it tracks relative
// remaining distance rather than an absolute `scrollTop`, it stays completely smooth even when
// PlainList prepends earlier rows above mid-scroll.

import { distanceFromBottom } from "./dom.ts";

/** Exponential smoothing time constant in milliseconds (~150ms settle on tap, zero stall when held). */
const SMOOTH_TAU_MS = 55;

/** Flush the final sub-pixel remainder once within this many pixels. */
const SETTLE_PX = 0.75;

/** Accumulating smooth scroll controller for a single transcript scroller at a time. */
export class SmoothScroller {
	#scroller: HTMLElement | null = null;
	#pane: ParentNode | null = null;
	#remaining = 0;
	#key: "PageUp" | "PageDown" = "PageDown";
	#lastTime = 0;
	#raf: number | null = null;

	/** Adds `delta` pixels to the running smooth scroll and drives rAF updates. */
	add(scroller: HTMLElement, pane: ParentNode, delta: number, key: "PageUp" | "PageDown"): void {
		if (this.#scroller !== scroller) this.stop();
		// If already at the bottom and pushing further down, click the to-end button if still shown.
		if (delta > 0 && distanceFromBottom(scroller) <= 1) {
			scroller.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: false }));
			pane.querySelector<HTMLButtonElement>("[data-transcript-to-end][data-shown] button")?.click();
			this.stop();
			return;
		}
		if (this.#scroller === null) {
			this.#scroller = scroller;
			this.#pane = pane;
			this.#remaining = 0;
			this.#lastTime = performance.now();
			scroller.addEventListener("wheel", this.#onInterrupt, { passive: true });
			scroller.addEventListener("pointerdown", this.#onInterrupt, { passive: true });
			scroller.addEventListener("touchstart", this.#onInterrupt, { passive: true });
		}
		// Reversing direction discards leftover momentum in the old direction so changes feel immediate.
		if (this.#remaining !== 0 && Math.sign(this.#remaining) !== Math.sign(delta)) {
			this.#remaining = 0;
		}
		this.#key = key;
		this.#remaining += delta;
		// Tell PlainList's `listenToReader` this is a reader scroll gesture right away.
		scroller.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: false }));
		if (this.#raf === null) {
			this.#lastTime = performance.now();
			this.#raf = requestAnimationFrame(this.#tick);
		}
	}

	/** Cancels any active smooth scroll immediately. */
	stop(): void {
		if (this.#raf !== null) {
			cancelAnimationFrame(this.#raf);
			this.#raf = null;
		}
		if (this.#scroller !== null) {
			this.#scroller.removeEventListener("wheel", this.#onInterrupt);
			this.#scroller.removeEventListener("pointerdown", this.#onInterrupt);
			this.#scroller.removeEventListener("touchstart", this.#onInterrupt);
			this.#scroller = null;
		}
		this.#pane = null;
		this.#remaining = 0;
	}

	readonly #onInterrupt = (): void => {
		this.stop();
	};

	readonly #tick = (now: number): void => {
		this.#raf = null;
		const scroller = this.#scroller;
		const pane = this.#pane;
		if (scroller === null || pane === null || !scroller.isConnected) {
			this.stop();
			return;
		}
		const dt = Math.min(64, Math.max(1, now - this.#lastTime));
		this.#lastTime = now;

		scroller.dispatchEvent(new KeyboardEvent("keydown", { key: this.#key, bubbles: false }));
		const before = scroller.scrollTop;
		if (Math.abs(this.#remaining) <= SETTLE_PX) {
			scroller.scrollBy({ top: this.#remaining, behavior: "instant" });
			this.stop();
			return;
		}

		const alpha = 1 - Math.exp(-dt / SMOOTH_TAU_MS);
		const step = this.#remaining * alpha;
		scroller.scrollBy({ top: step, behavior: "instant" });
		this.#remaining -= step;

		// If the browser clamped at the top or bottom edge and couldn't move, finish cleanly.
		if (Math.abs(scroller.scrollTop - before) < 0.01) {
			this.stop();
			return;
		}
		this.#raf = requestAnimationFrame(this.#tick);
	};
}
