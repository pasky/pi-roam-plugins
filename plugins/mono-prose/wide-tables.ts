// Overflow rescue for capped wide markdown tables in assistant answers:
// CSS caps each column's preferred width (`--pasky-col-cap`), keeping 2–4 column tables proportional instead of
// stretching prose across the whole monitor. In Chromium's TablesNG, `max-inline-size` on `th`/`td` also caps
// `min-content`, so an unbreakable token or wide image would bleed into the next column. Because wrappable text has
// already wrapped under the CSS cap, any overflowing cell's `scrollWidth` directly reports its exact `min-content`
// width; setting `--pasky-cell-min` on just that cell widens its column to fit without blowing out prose rows.

/** Selector matching top-level (and top-level `<details>`) markdown tables inside assistant answers. */
export const WIDE_TABLE_SELECTOR = [
	"[data-transcript-answer] [data-transcript-markdown] > div > div > table",
	"[data-transcript-answer] [data-transcript-markdown] > div > details > div > div > table",
].join(", ");

const CELL_MIN_PROP = "--pasky-cell-min";

export type CellOverflowMetrics = {
	readonly scrollWidth: number;
	readonly clientWidth: number;
	readonly offsetWidth: number;
	readonly paddingInlineStart: number;
	readonly paddingInlineEnd: number;
	readonly boxSizing: string;
};

/**
 * Computes the `--pasky-cell-min` pixel value needed so an overflowing table cell fits its unbreakable content
 * without bleeding into adjacent columns, or `null` when the cell is hidden or does not overflow.
 *
 * Per CSSOM View, `scrollWidth` on an overflowing box includes `padding-inline-start` + overflowing content width
 * (not `padding-inline-end`), so `scrollWidth - paddingInlineStart` is the exact content-box width required.
 */
export function cellMinWidthPx(metrics: CellOverflowMetrics): number | null {
	if (metrics.clientWidth <= 0 || metrics.scrollWidth <= metrics.clientWidth + 1) return null;
	const contentNeeded = metrics.scrollWidth - metrics.paddingInlineStart;
	if (contentNeeded <= 0) return null;
	const needed =
		metrics.boxSizing === "border-box"
			? contentNeeded +
				metrics.paddingInlineStart +
				metrics.paddingInlineEnd +
				(metrics.offsetWidth - metrics.clientWidth)
			: contentNeeded;
	return Math.ceil(needed);
}

/** Measures all cells in `table` in a single read pass, then updates `--pasky-cell-min` on any overflowing cell. */
export function rescueTableOverflow(table: HTMLTableElement): void {
	const cells = table.querySelectorAll<HTMLTableCellElement>("th, td");
	const updates: Array<readonly [HTMLTableCellElement, string]> = [];
	for (const cell of cells) {
		if (cell.clientWidth <= 0 || cell.scrollWidth <= cell.clientWidth + 1) continue;
		const style = getComputedStyle(cell);
		const px = cellMinWidthPx({
			scrollWidth: cell.scrollWidth,
			clientWidth: cell.clientWidth,
			offsetWidth: cell.offsetWidth,
			paddingInlineStart: Number.parseFloat(style.paddingInlineStart) || 0,
			paddingInlineEnd: Number.parseFloat(style.paddingInlineEnd) || 0,
			boxSizing: style.boxSizing,
		});
		if (px === null) continue;
		const next = `${px}px`;
		if (cell.style.getPropertyValue(CELL_MIN_PROP) !== next) {
			updates.push([cell, next]);
		}
	}
	for (const [cell, value] of updates) {
		cell.style.setProperty(CELL_MIN_PROP, value);
	}
}

function collectWideTablesFromNode(node: Node, into: Set<HTMLTableElement>): void {
	if (!(node instanceof Element)) return;
	if (node instanceof HTMLTableElement && node.matches(WIDE_TABLE_SELECTOR)) {
		into.add(node);
		return;
	}
	const ancestor = node.closest<HTMLTableElement>("table");
	if (ancestor?.matches(WIDE_TABLE_SELECTOR)) {
		into.add(ancestor);
		return;
	}
	for (const table of node.querySelectorAll<HTMLTableElement>(WIDE_TABLE_SELECTOR)) {
		into.add(table);
	}
}

/**
 * Watches wide markdown tables under `root` and rescues any cell whose unbreakable content (long token, nowrap chip,
 * image) overflows the CSS per-column cap. Returns a cleanup function that disconnects observers and clears overrides.
 */
export function watchWideTables(root: Document = document): () => void {
	const pending = new Set<HTMLTableElement>();
	const observedScrollers = new Set<Element>();
	let frame: number | null = null;

	const resizeObserver =
		typeof ResizeObserver === "undefined"
			? null
			: new ResizeObserver(() => {
					queueAll();
				});

	const ensureScrollerObserved = (table: HTMLTableElement): void => {
		if (resizeObserver === null) return;
		for (const el of observedScrollers) {
			if (!el.isConnected) {
				resizeObserver.unobserve(el);
				observedScrollers.delete(el);
			}
		}
		const scroller = table.closest("[data-selectable]")?.parentElement;
		if (scroller === null || scroller === undefined || observedScrollers.has(scroller)) return;
		observedScrollers.add(scroller);
		resizeObserver.observe(scroller);
	};

	const flush = (): void => {
		frame = null;
		for (const table of pending) {
			if (!table.isConnected || !table.matches(WIDE_TABLE_SELECTOR)) continue;
			ensureScrollerObserved(table);
			rescueTableOverflow(table);
		}
		pending.clear();
	};

	const schedule = (): void => {
		if (frame !== null || pending.size === 0) return;
		frame = requestAnimationFrame(flush);
	};

	const queueAll = (): void => {
		for (const table of root.querySelectorAll<HTMLTableElement>(WIDE_TABLE_SELECTOR)) {
			pending.add(table);
		}
		schedule();
	};

	const mutationObserver = new MutationObserver((records) => {
		for (const record of records) {
			if (record.type === "characterData") {
				const cell = record.target.parentElement?.closest<HTMLTableCellElement>("th, td");
				if (cell !== null && cell !== undefined) {
					const table = cell.closest<HTMLTableElement>("table");
					if (table?.matches(WIDE_TABLE_SELECTOR)) {
						cell.style.removeProperty(CELL_MIN_PROP);
						pending.add(table);
					}
				}
				continue;
			}
			const targetEl = record.target instanceof Element ? record.target : record.target.parentElement;
			const cell = targetEl?.closest<HTMLTableCellElement>("th, td");
			if (cell !== null && cell !== undefined) {
				const table = cell.closest<HTMLTableElement>("table");
				if (table?.matches(WIDE_TABLE_SELECTOR)) {
					cell.style.removeProperty(CELL_MIN_PROP);
					pending.add(table);
				}
				continue;
			}
			if (targetEl !== null) collectWideTablesFromNode(targetEl, pending);
			for (const added of record.addedNodes) collectWideTablesFromNode(added, pending);
		}
		schedule();
	});

	const onImageLoad = (event: Event): void => {
		const target = event.target;
		if (!(target instanceof HTMLImageElement)) return;
		const table = target.closest<HTMLTableElement>("table");
		if (table?.matches(WIDE_TABLE_SELECTOR)) {
			pending.add(table);
			schedule();
		}
	};

	const onDetailsToggle = (event: Event): void => {
		const target = event.target;
		if (!(target instanceof HTMLDetailsElement) || !target.open) return;
		for (const table of target.querySelectorAll<HTMLTableElement>(WIDE_TABLE_SELECTOR)) {
			pending.add(table);
		}
		schedule();
	};

	mutationObserver.observe(root.body ?? root.documentElement, {
		childList: true,
		subtree: true,
		characterData: true,
	});
	root.addEventListener("load", onImageLoad, true);
	root.addEventListener("toggle", onDetailsToggle, true);
	queueAll();

	return () => {
		if (frame !== null) cancelAnimationFrame(frame);
		mutationObserver.disconnect();
		resizeObserver?.disconnect();
		root.removeEventListener("load", onImageLoad, true);
		root.removeEventListener("toggle", onDetailsToggle, true);
		for (const cell of root.querySelectorAll<HTMLTableCellElement>(
			`th[style*="${CELL_MIN_PROP}"], td[style*="${CELL_MIN_PROP}"]`,
		)) {
			cell.style.removeProperty(CELL_MIN_PROP);
		}
	};
}
