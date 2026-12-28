// Measures elements only while they are on screen. Pi Roam's transcript skips the rows off screen
// (`content-visibility: auto`), and measuring anything in a skipped row, even asking whether it is skipped, lays it out
// after all: over a second for a long session's tables and code blocks. An intersection observer tells what is on
// screen after the browser's own layout, so nothing is laid out for it.

export type OnScreen = {
	/** Has `element` measured: in the next frame when it is on screen, else once it comes there. */
	look(element: HTMLElement): void;
	stop(): void;
};

/** Calls `measure` with the elements to measure, all at once, so it can read them all before it writes. */
export function onScreen(measure: (elements: readonly HTMLElement[]) => void): OnScreen {
	const shown = new Set<Element>();
	const pending = new Set<HTMLElement>();
	let frame: number | null = null;
	const observer = new IntersectionObserver((entries) => {
		const came: HTMLElement[] = [];
		for (const { target, isIntersecting } of entries) {
			if (!target.isConnected) observer.unobserve(target);
			if (!isIntersecting) shown.delete(target);
			else if (!shown.has(target)) {
				shown.add(target);
				pending.delete(target as HTMLElement);
				came.push(target as HTMLElement);
			}
		}
		if (came.length > 0) measure(came);
	});
	const flush = () => {
		frame = null;
		const now = [...pending].filter((element) => element.isConnected);
		pending.clear();
		if (now.length > 0) measure(now);
	};
	return {
		look(element) {
			observer.observe(element);
			if (!shown.has(element)) return;
			pending.add(element);
			frame ??= requestAnimationFrame(flush);
		},
		stop() {
			if (frame !== null) cancelAnimationFrame(frame);
			observer.disconnect();
		},
	};
}
