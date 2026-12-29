// Writes the times onto the transcript's rows, as attributes and a custom property that `work-times.css` draws: Pi Roam
// draws the rows, and generated content stays out of selections and copies. Reads no layout but in a resize observer,
// where it is fresh: measuring a row off screen would lay it out.

import { callOf, clockOf, elapsedText, type RowName, type TimeBook, tookText } from "./time-book.ts";

const TOOK = "--pasky-took";
const STEP = "--pasky-step";

/** The working line is among the last rows: what can stand below it is a running call's result and queued messages. */
const LAST_ROWS = 12;

/** The least room left of the text for each form, the widest first (`work-times.css` sets their sizes). */
const FORMS = [
	{ form: "long", room: 94 },
	{ form: "short", room: 68 },
	{ form: "tight", room: 32 },
] as const;

export type Annotator = {
	/** Writes the rows again at the next frame: the book or what runs changed. */
	refresh(): void;
	stop(): void;
};

export type Going = {
	/** The calls running now, by id. */
	readonly calls: ReadonlySet<string>;
	/** When the message being written began. */
	readonly writing: number | undefined;
	/** Whether a turn is going on. */
	readonly turn: boolean;
};

/**
 * Keeps the rows of `conversation`'s transcript annotated: the one nearest to `anchor`, an element of its composer
 * (kept sessions stay in the page, and conversations of two sessions may share a key). `onRows` hears the rows drawn.
 */
export function annotate(
	anchor: HTMLElement,
	conversation: string,
	book: TimeBook,
	going: () => Going,
	onRows: (rows: readonly RowName[]) => void,
): Annotator {
	let content: HTMLElement | null = null;
	let frame: number | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;

	const rooms = new ResizeObserver(() => {
		const scroller = content?.parentElement;
		if (!content || !scroller) return;
		const outside = content.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
		const room = outside + (Number.parseFloat(getComputedStyle(content).paddingInlineStart) || 0);
		content.dataset.paskyTimes = FORMS.find((each) => room >= each.room)?.form ?? "none";
	});
	const rowsChange = new MutationObserver(() => {
		// At once: a new working line is not to show Pi Roam's own count for a frame.
		if (frame !== undefined) cancelAnimationFrame(frame);
		write();
	});

	const find = () => {
		if (content?.isConnected) return;
		rooms.disconnect();
		rowsChange.disconnect();
		content = null;
		const selector = `[data-transcript="${CSS.escape(conversation)}"] [data-selectable]`;
		for (let around = anchor.parentElement; around !== null && content === null; around = around.parentElement)
			content = around.querySelector<HTMLElement>(selector);
		if (content === null) return;
		rooms.observe(content);
		if (content.parentElement !== null) rooms.observe(content.parentElement);
		rowsChange.observe(content, { childList: true });
	};

	const write = () => {
		frame = undefined;
		find();
		if (content === null) return;
		const { calls, writing, turn } = going();
		const now = Date.now();
		const names: RowName[] = [];
		let day = clockOf(now).day;
		const rows = content.querySelectorAll<HTMLElement>(":scope > [data-row-key]");
		content.toggleAttribute("data-pasky-turn", turn);
		for (const [index, row] of rows.entries()) {
			const name = { key: row.dataset.rowKey ?? "", anchor: row.dataset.scrollAnchor ?? "" };
			names.push(name);
			const times = book.of(name);
			// The line of a run with nothing committed yet: what is being written.
			const at = times?.at ?? (name.anchor.startsWith("act:") ? writing : undefined);
			if (at === undefined) {
				delete row.dataset.paskyAt;
				delete row.dataset.paskyAtShort;
			} else {
				const clock = clockOf(at);
				const date = clock.day === day ? "" : `${clock.day.slice(5)}\n`;
				day = clock.day;
				put(row, "paskyAt", date + clock.long);
				put(row, "paskyAtShort", date + clock.short);
			}
			// The styles show it on the working line only.
			const working = turn && index >= rows.length - LAST_ROWS && name.key.startsWith("act:");
			const call = callOf(name);
			// A notice below a run's line makes Pi Roam take the run for over ("0s") while its last call still runs.
			const still = name.key.startsWith("act:") && call !== undefined && calls.has(call);
			row.toggleAttribute("data-pasky-still", still);
			const step = working || (still && turn) ? book.stepStart(call, calls, writing) : undefined;
			setText(row, STEP, step === undefined ? undefined : elapsedText(now - step));
			if (call === undefined || !/^[sc]:/.test(name.key)) continue;
			const start = calls.has(call) ? book.startOf(call) : undefined;
			const took =
				times?.tookMs !== undefined
					? tookText(times.tookMs)
					: start === undefined
						? undefined
						: elapsedText(now - start);
			setText(row, TOOK, took);
		}
		if (calls.size > 0 || turn) timer ??= setInterval(refresh, 1000);
		else {
			clearInterval(timer);
			timer = undefined;
		}
		onRows(names);
	};
	const refresh = () => {
		frame ??= requestAnimationFrame(write);
	};

	// The transcript comes after its composer, and goes and comes with a reload of the conversation.
	const pageChange = new MutationObserver(() => {
		if (!content?.isConnected) refresh();
	});
	pageChange.observe(document.body, { childList: true, subtree: true });
	refresh();

	return {
		refresh,
		stop() {
			if (frame !== undefined) cancelAnimationFrame(frame);
			clearInterval(timer);
			pageChange.disconnect();
			rowsChange.disconnect();
			rooms.disconnect();
			if (content === null) return;
			delete content.dataset.paskyTimes;
			delete content.dataset.paskyTurn;
			for (const row of content.querySelectorAll<HTMLElement>(":scope > [data-row-key]")) {
				delete row.dataset.paskyAt;
				delete row.dataset.paskyAtShort;
				setText(row, TOOK, undefined);
				setText(row, STEP, undefined);
				delete row.dataset.paskyStill;
			}
		},
	};
}

/** Sets custom property `name` of `row` to `text` as a CSS string. */
function setText(row: HTMLElement, name: string, text: string | undefined): void {
	const value = text === undefined ? "" : `"${text}"`;
	if (row.style.getPropertyValue(name) === value) return;
	if (value === "") row.style.removeProperty(name);
	else row.style.setProperty(name, value);
}

function put(row: HTMLElement, name: "paskyAt" | "paskyAtShort", value: string): void {
	if (row.dataset[name] !== value) row.dataset[name] = value;
}
