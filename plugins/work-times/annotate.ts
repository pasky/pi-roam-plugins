// Writes the times onto the transcript's rows, as attributes and a custom property that `work-times.css` draws: Pi Roam
// draws the rows, and generated content stays out of selections and copies. Reads no layout but in a resize observer,
// where it is fresh: measuring a row off screen would lay it out.

import { callOf, clockOf, elapsedText, partTexts, type RowName, type TimeBook, tookText } from "./time-book.ts";

const TOOK = "--pasky-took";
const LINE = "--pasky-line";
const PARTS = "--pasky-parts";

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

/** The words of a line that is over. */
export type Words = {
	readonly total: string;
	readonly model: string;
	readonly tools: string;
	readonly other: string;
};

export type Going = {
	/** The calls running now, by id. */
	readonly calls: ReadonlySet<string>;
	/** The calls of this round, whether they run, wait or are over. */
	readonly round: ReadonlySet<string>;
	/** When the message being written began. */
	readonly writing: number | undefined;
	/** Whether that message has thinking, which the line above its text shows. */
	readonly thinking: boolean;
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
	words: () => Words,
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
	const rowsChange = new MutationObserver((changes) => {
		// Not the text of an answer being written, nor a count's.
		const lines = changes.some(
			({ type, target, addedNodes }) =>
				type === "attributes" ||
				target === content ||
				[...addedNodes].some(
					(node) => node instanceof Element && node.querySelector("[data-transcript-activity]") !== null,
				),
		);
		if (!lines) return;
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
		for (let around = anchor.parentElement; around !== null && content === null; around = around.parentElement) {
			content = around.querySelector<HTMLElement>(selector);
			if (around.matches("[data-coding-session], [data-subagents-pane]")) break;
		}
		if (content === null) return;
		rooms.observe(content);
		if (content.parentElement !== null) rooms.observe(content.parentElement);
		rowsChange.observe(content, {
			childList: true,
			subtree: true,
			attributes: true,
			// Which step a line shows, and the last one it has.
			attributeFilter: ["data-value", "data-scroll-anchor"],
		});
	};

	/** How long step `id` has been going, or took; none before it starts or when its start isn't known. */
	const stepText = (id: string, now: number): string | undefined => {
		const { calls, writing } = going();
		const start = calls.has(id)
			? book.startOf(id)
			: id === `t:${writing}` || id === `w:${writing}`
				? writing
				: undefined;
		if (start !== undefined) return elapsedText(now - start);
		const took = calls.has(id) ? undefined : book.tookOf(id);
		return took === undefined ? undefined : tookText(took);
	};

	const write = () => {
		frame = undefined;
		find();
		if (content === null) return;
		const { calls, round, writing, thinking } = going();
		const now = Date.now();
		const names: RowName[] = [];
		let day = clockOf(now).day;
		const rows = content.querySelectorAll<HTMLElement>(":scope > [data-row-key]");
		for (const [index, row] of rows.entries()) {
			const name = { key: row.dataset.rowKey ?? "", anchor: row.dataset.scrollAnchor ?? "" };
			names.push(name);
			const times = book.of(name);
			const line = name.key.startsWith("act:") ? row.querySelector<HTMLElement>("[data-transcript-activity]") : null;
			const block = line === null ? undefined : book.blockOf(name);
			// The line of a run with nothing committed yet: what is being written.
			const at = block?.at ?? times?.at ?? (name.anchor.startsWith("act:") ? writing : undefined);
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
			const call = callOf(name);
			if (line !== null) {
				const shown = line.dataset.value ?? "";
				let text: string | undefined;
				let parts: string | undefined;
				const open = block?.open.filter((id) => round.has(id)) ?? [];
				// A line that is over keeps its total, whichever step a person turned it to.
				if (line.querySelector(":scope > [data-transcript-working]") !== null) text = stepText(shown, now);
				// A notice or a result shown in between ended the line while a call of it still runs or waits.
				else if (open.length > 0) text = stepText(open.find((id) => calls.has(id)) ?? "", now);
				else if (thinking && writing !== undefined && rows[index + 1]?.dataset.rowKey === `a:${writing}`)
					// Its last thought's message is still being written: no total yet.
					text = stepText(`t:${writing}`, now);
				else if (block?.total !== undefined) {
					const { total, model, tools, other } = words();
					const { ms } = block.total;
					text = `${total} ${tookText(ms)}`;
					const texts = partTexts(ms, [block.total.model, block.total.tools, block.total.other]);
					parts = [model, tools, other]
						.map((word, part) => `${word}  ${texts[part]}`)
						.filter((_, part) => !/^0(?:ms|s)$/.test(texts[part]!))
						.join("\\a ");
				}
				setText(row, LINE, text);
				setText(row, PARTS, parts);
			}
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
		if (calls.size > 0 || writing !== undefined) timer ??= setInterval(refresh, 1000);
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
			for (const row of content.querySelectorAll<HTMLElement>(":scope > [data-row-key]")) {
				delete row.dataset.paskyAt;
				delete row.dataset.paskyAtShort;
				setText(row, TOOK, undefined);
				setText(row, LINE, undefined);
				setText(row, PARTS, undefined);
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
