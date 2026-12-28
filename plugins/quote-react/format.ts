// Pure formatting, middle-ellipsis, composer-append, and popup-placement helpers for quote-react.

/** Default character limit for the quoted excerpt before middle-ellipsizing (tweet-sized). */
export const DEFAULT_MAX_QUOTE_LENGTH = 280;

/** Separator inserted in the middle of a capped quote. */
const ELLIPSIS = " … ";

/** Collapses all internal whitespace and newlines into single spaces and trims ends. */
export function normalizeQuote(raw: string): string {
	return raw.replace(/\s+/g, " ").trim();
}

/**
 * Splits a string into Unicode code points so slicing never splits a UTF-16 surrogate pair
 * (e.g. emoji or supplementary CJK characters).
 */
function codePoints(text: string): string[] {
	return Array.from(text);
}

/**
 * Snaps a prefix slice back to a clean word boundary if whitespace appears in the trailing 30%
 * of the slice, avoiding mid-word chops while still handling long space-less tokens (URLs, hashes).
 */
function trimHeadToWord(slice: string): string {
	const trimmed = slice.trimEnd();
	if (trimmed.length === 0) return "";
	const lastSpace = trimmed.lastIndexOf(" ");
	if (lastSpace > 0 && lastSpace >= Math.floor(trimmed.length * 0.7)) {
		return trimmed.slice(0, lastSpace).trimEnd();
	}
	return trimmed;
}

/**
 * Snaps a suffix slice forward to a clean word boundary if whitespace appears in the leading 30%
 * of the slice.
 */
function trimTailToWord(slice: string): string {
	const trimmed = slice.trimStart();
	if (trimmed.length === 0) return "";
	const firstSpace = trimmed.indexOf(" ");
	if (firstSpace >= 0 && firstSpace <= Math.ceil(trimmed.length * 0.3)) {
		return trimmed.slice(firstSpace + 1).trimStart();
	}
	return trimmed;
}

/**
 * Normalizes `raw` to a single line and caps it to `maxLength` characters (code points),
 * ellipsizing in the middle (` … `) at clean word boundaries when it exceeds the limit.
 */
export function ellipsizeMiddle(raw: string, maxLength: number = DEFAULT_MAX_QUOTE_LENGTH): string {
	const normalized = normalizeQuote(raw);
	const points = codePoints(normalized);
	if (points.length <= maxLength) return normalized;
	const minUseful = ELLIPSIS.length + 2;
	if (maxLength < minUseful) {
		return points.slice(0, Math.max(0, maxLength)).join("");
	}

	const budget = maxLength - ELLIPSIS.length;
	// Favor the start slightly (~55%) because passages usually introduce their topic early.
	const headBudget = Math.ceil(budget * 0.55);
	const tailBudget = budget - headBudget;

	const rawHead = points.slice(0, headBudget).join("");
	const rawTail = points.slice(points.length - tailBudget).join("");

	// Only snap to word boundary if the cut itself landed mid-word (not already adjacent to whitespace).
	const headCutMidWord = points[headBudget - 1] !== " " && points[headBudget] !== " ";
	const tailCutMidWord = points[points.length - tailBudget] !== " " && points[points.length - tailBudget - 1] !== " ";

	const head = (headCutMidWord ? trimHeadToWord(rawHead) : rawHead.trimEnd()) || rawHead.trimEnd();
	const tail = (tailCutMidWord ? trimTailToWord(rawTail) : rawTail.trimStart()) || rawTail.trimStart();

	return `${head}${ELLIPSIS}${tail}`;
}

/** Formats one quoted reaction block: `> [ellipsized original text]\n[trimmed reaction]\n`, ready for typing on the next line. */
export function formatReactionBlock(
	quote: string,
	reaction: string,
	maxQuoteLength: number = DEFAULT_MAX_QUOTE_LENGTH,
): string {
	const quoted = ellipsizeMiddle(quote, maxQuoteLength);
	const body = reaction.trim();
	return `> ${quoted}\n${body}\n`;
}

/**
 * Computes how to append a new reaction block to the current composer segments:
 * - Empty or whitespace-only draft -> replace any stray whitespace with no leading newlines.
 * - Non-empty draft -> separate cleanly with a blank line (`\n\n` unless trailing newlines already exist).
 */
export function appendPlan(segments: readonly (string | object)[]): {
	readonly replaceWhitespaceLength: number | null;
	readonly prefix: string;
} {
	const hasChip = segments.some((segment) => typeof segment !== "string");
	if (!hasChip) {
		const whole = (segments as readonly string[]).join("");
		if (whole.trim() === "") {
			return { replaceWhitespaceLength: whole.length > 0 ? whole.length : null, prefix: "" };
		}
		if (whole.endsWith("\n\n")) return { replaceWhitespaceLength: null, prefix: "" };
		if (whole.endsWith("\n")) return { replaceWhitespaceLength: null, prefix: "\n" };
		return { replaceWhitespaceLength: null, prefix: "\n\n" };
	}

	// Trailing chips count as non-newline content; inspect any trailing text segment(s).
	let trailing = "";
	for (let i = segments.length - 1; i >= 0; i -= 1) {
		const segment = segments[i];
		if (typeof segment !== "string") break;
		trailing = segment + trailing;
	}
	if (trailing.endsWith("\n\n")) return { replaceWhitespaceLength: null, prefix: "" };
	if (trailing.endsWith("\n")) return { replaceWhitespaceLength: null, prefix: "\n" };
	return { replaceWhitespaceLength: null, prefix: "\n\n" };
}

/** Minimal box geometry matching DOMRect fields used by placement math. */
export type BoxRect = {
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
	readonly width: number;
	readonly height: number;
};

/** Input rectangles and dimensions for positioning the floating reaction popup. */
export type PlacementInput = {
	readonly selection: BoxRect;
	readonly scroller: BoxRect;
	readonly column: BoxRect | null;
	readonly viewportWidth: number;
	readonly viewportHeight: number;
	readonly popupHeight: number;
	/** Top of the capitals in the selection's first line of text, in the viewport. */
	readonly selectionCapTop: number;
	/** Top of the capitals in the popup's first quoted line, from the popup's top. */
	readonly quoteCapTop: number;
};

/** Computed fixed-position geometry for the popup card. */
export type PopupPlacement = {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	/** `"margin"` when cleanly beside the column/selection; `"below"` or `"above"` when docked over narrow panes. */
	readonly placement: "margin" | "below" | "above";
};

/** Preferred popup width when plenty of horizontal margin is available. */
const PREFERRED_WIDTH = 300;
/** Minimum comfortable popup width before switching from right-gutter to below/above placement. */
const MIN_MARGIN_WIDTH = 220;
/** Gap between the text column/selection and the popup. */
const GUTTER_GAP = 12;
/** Inset kept from the scroller's right edge so we never cover the scrollbar or quiet-work edge ticks. */
const SCROLLBAR_INSET = 22;
/** Padding kept from the scroller / viewport edges. */
const EDGE_PADDING = 10;

function clamp(value: number, min: number, max: number): number {
	if (max < min) return min;
	return Math.min(Math.max(value, min), max);
}

/**
 * Places the reaction popup on the right of the chat column when there is a right margin (wide desktop panes),
 * right beside the selection if room exists there, or aligned to the right edge just below (or above) the
 * selection in narrow/split panes so it never obscures the highlighted text.
 */
export function computePopupPlacement(input: PlacementInput): PopupPlacement {
	const { selection, scroller, column, viewportWidth, viewportHeight, popupHeight } = input;
	/** Beside the selection, the capitals of the quote's first line start level with the selection's (so `top` is not rounded). */
	const levelTop = input.selectionCapTop - input.quoteCapTop;

	const paneLeft = Math.max(scroller.left + EDGE_PADDING, EDGE_PADDING);
	const paneRight = Math.min(scroller.right - SCROLLBAR_INSET, viewportWidth - EDGE_PADDING);
	const minTop = Math.max(scroller.top + EDGE_PADDING, EDGE_PADDING);
	const maxTop = Math.min(scroller.bottom - popupHeight - EDGE_PADDING, viewportHeight - popupHeight - EDGE_PADDING);

	// 1. Wide right margin next to the centered transcript column.
	if (column !== null) {
		const marginLeft = column.right + GUTTER_GAP;
		const availableRight = paneRight - marginLeft;
		if (availableRight >= MIN_MARGIN_WIDTH) {
			const width = Math.min(PREFERRED_WIDTH, Math.floor(availableRight));
			const top = clamp(levelTop, minTop, maxTop);
			return { left: Math.round(marginLeft), top, width, placement: "margin" };
		}
	}

	// 2. Room directly to the right of the highlighted text itself (e.g. short line in a medium pane).
	const besideLeft = selection.right + GUTTER_GAP;
	const availableBeside = paneRight - besideLeft;
	if (availableBeside >= MIN_MARGIN_WIDTH) {
		const width = Math.min(PREFERRED_WIDTH, Math.floor(availableBeside));
		const top = clamp(levelTop, minTop, maxTop);
		return { left: Math.round(besideLeft), top, width, placement: "margin" };
	}

	// 3. Narrow / split pane: dock to the right edge of the pane, below (or above) the selection so the quote stays visible.
	const maxPaneWidth = Math.max(180, Math.floor(paneRight - paneLeft));
	const width = Math.min(PREFERRED_WIDTH, maxPaneWidth);
	const left = clamp(paneRight - width, paneLeft, Math.max(paneLeft, viewportWidth - width - EDGE_PADDING));

	const belowTop = selection.bottom + 8;
	if (belowTop <= maxTop) {
		return { left: Math.round(left), top: Math.round(Math.max(belowTop, minTop)), width, placement: "below" };
	}

	const aboveTop = selection.top - popupHeight - 8;
	if (aboveTop >= minTop) {
		return { left: Math.round(left), top: Math.round(Math.min(aboveTop, maxTop)), width, placement: "above" };
	}

	return {
		left: Math.round(left),
		top: Math.round(clamp(selection.bottom + 8, minTop, maxTop)),
		width,
		placement: "below",
	};
}
