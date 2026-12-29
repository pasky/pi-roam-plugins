// When things of one conversation happened (pure), collected from its entries, and which of them a transcript row
// shows. Rows name what they show in their key and scroll anchor (Pi Roam's `rows.ts`).

import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";

/** The parts of a stored model message read here; an older entry may lack any of them. */
type StoredMessage = {
	readonly role?: string;
	/** An assistant message's start, a tool result's end. */
	readonly timestamp?: number;
	readonly durationMs?: number;
	readonly toolCallId?: string;
	readonly content?: unknown;
};

/** A part of a model message's content. */
type Part = { readonly type?: string; readonly id?: string; readonly text?: string; readonly thinking?: string };

type Call = {
	/** The entry that told of it last. */
	readonly entry: number;
	/** The entry of the message that made it. */
	readonly by?: number;
	/** When that message was complete: the earliest it can have started. */
	readonly made?: number;
	readonly ended?: number;
	readonly tookMs?: number;
};

/** A model message: its time, and its steps in the order the transcript shows them. */
type Message = { readonly start: number; readonly end: number; readonly steps: readonly string[] };

type Span = readonly [start: number, end: number];

/** A line's steps: when they began, and once all are over how long they took and what that was spent on. */
export type Block = {
	readonly at?: number;
	readonly total?: { readonly ms: number; readonly model: number; readonly tools: number; readonly other: number };
	/** Its calls without a result. */
	readonly open: readonly string[];
	/** The loaded entries begin within it. */
	readonly cut: boolean;
};

/** What a row shows: when it happened, and for a tool call how long it took. */
export type RowTimes = { readonly at?: number; readonly tookMs?: number };

/** A row as the page has it. */
export type RowName = { readonly key: string; readonly anchor: string };

/** A page of entries to ask the conversation for. */
export type Missing = {
	readonly minEntry?: number;
	readonly maxEntry?: number;
	readonly order: "ascending" | "descending";
};

export class TimeBook {
	/** Every entry seen, with its time where it has one. */
	readonly #entries = new Map<number, number | undefined>();
	readonly #calls = new Map<string, Call>();
	/** The entries' ids, the newest first. */
	#newest: readonly number[] = [];
	readonly #messages = new Map<number, Message>();
	/** The message each step came in, and where each entry stands in `#newest`. */
	readonly #steps = new Map<string, number>();
	#places = new Map<number, number>();
	/** The lines worked out since entries last came. */
	readonly #blocks = new Map<string, Block | undefined>();
	/** Entries that end a line: neither a model message, a tool result nor a system prompt. */
	readonly #bounds = new Set<number>();
	/** When calls were seen to start, by id. */
	readonly #started: Map<string, number>;

	constructor(started = new Map<string, number>()) {
		this.#started = started;
	}

	add(entries: readonly EntryRecord[]): void {
		for (const entry of entries) {
			if (this.#entries.has(entry.id)) continue;
			const message = entry.model?.[0] as StoredMessage | undefined;
			this.#entries.set(entry.id, message?.timestamp);
			if (message?.role !== "assistant" && message?.role !== "toolResult" && entry.kind !== "pi.system")
				this.#bounds.add(entry.id);
			if (message?.timestamp === undefined) continue;
			if (message.role === "assistant") this.#assistant(entry.id, message.timestamp, message);
			else if (message.role === "toolResult" && message.toolCallId !== undefined) {
				this.#calls.set(message.toolCallId, {
					...this.#calls.get(message.toolCallId),
					entry: entry.id,
					ended: message.timestamp,
					...(message.durationMs === undefined ? {} : { tookMs: message.durationMs }),
				});
			}
		}
		if (this.#newest.length === this.#entries.size) return;
		this.#newest = [...this.#entries.keys()].sort((a, b) => b - a);
		this.#places = new Map(this.#newest.map((id, place) => [id, place]));
		this.#blocks.clear();
	}

	#assistant(entry: number, start: number, message: StoredMessage): void {
		const end = start + (message.durationMs ?? 0);
		const parts = Array.isArray(message.content) ? (message.content as Part[]) : [];
		const steps: string[] = [];
		if (parts.some((part) => part.type === "thinking" && part.thinking?.trim())) steps.push(`t:${start}`);
		if (parts.some((part) => part.type === "text" && part.text?.trim())) steps.push(`w:${start}`);
		for (const part of parts) {
			if (part.type !== "toolCall" || part.id === undefined) continue;
			steps.push(part.id);
			this.#calls.set(part.id, { entry, ...this.#calls.get(part.id), by: entry, made: end });
		}
		this.#messages.set(entry, { start, end, steps });
		for (const step of steps) this.#steps.set(step, entry);
	}

	/** How long step `id` took: a call as measured, a thought or text its whole message (its parts have no times). */
	tookOf(id: string): number | undefined {
		const at = /^[tw]:(\d+)$/.exec(id)?.[1];
		if (at === undefined) return this.#calls.get(id)?.tookMs;
		const message = this.#messages.get(this.#steps.get(id) ?? -1);
		return message === undefined ? undefined : message.end - message.start;
	}

	/**
	 * The steps of line `row` (`act:<key of the row before>`, anchored to its last step), `undefined` with none known.
	 * They reach back to the row before or an entry that ends a line. A message's time counts where its first step is.
	 */
	blockOf(row: RowName): Block | undefined {
		const name = `${row.key}\n${row.anchor}`;
		if (!this.#blocks.has(name)) this.#blocks.set(name, this.#block(row));
		return this.#blocks.get(name);
	}

	#block(row: RowName): Block | undefined {
		const last = /^run:(.+)$/s.exec(row.anchor)?.[1];
		const place = this.#places.get(this.#steps.get(last ?? "") ?? -1);
		if (last === undefined || place === undefined) return undefined;
		const key = row.key.slice("act:".length);
		const thought = this.#entries.get(Number(/^th:(\d+)$/.exec(key)?.[1]));
		const before = thought === undefined ? stepBefore(key) : `t:${thought}`;
		// A failed or stopped message's row follows its steps; what a gap hides isn't known.
		const ended = Number(/^(?:fail|stop):(\d+)$/.exec(key)?.[1]);
		const gap = Number(/^gap:(\d+)$/.exec(key)?.[1]);
		const open: string[] = [];
		const model: Span[] = [];
		const tools: Span[] = [];
		let found = false;
		let cut = true;
		let first: string | undefined;
		walk: for (const entry of this.#newest.slice(place)) {
			if (entry <= gap) break;
			if (this.#bounds.has(entry) || entry === ended) {
				cut = false;
				break;
			}
			const message = this.#messages.get(entry);
			if (message === undefined) continue;
			for (const [index, step] of [...message.steps.entries()].reverse()) {
				found ||= step === last;
				if (!found) continue;
				if (step === before) {
					cut = false;
					break walk;
				}
				first = step;
				const call = this.#calls.get(step);
				if (call?.ended !== undefined && call.tookMs !== undefined)
					tools.push([call.ended - call.tookMs, call.ended]);
				if (call !== undefined && call.ended === undefined) open.push(step);
				if (index === 0) model.push([message.start, message.end]);
			}
		}
		if (first === undefined) return undefined;
		const spans = [...model, ...tools];
		if (spans.length === 0) {
			const at = this.startOf(first);
			return { cut, open, ...(at === undefined ? {} : { at }) };
		}
		const at = Math.min(...spans.map(([start]) => start));
		if (cut) return { cut, open, at };
		const ms = Math.max(...spans.map(([, end]) => end)) - at;
		const busy = lengthOf(spans);
		const inTools = lengthOf(tools);
		return { cut, open, at, total: { ms, tools: inTools, model: busy - inTools, other: ms - busy } };
	}

	/** Call `id` was seen to start at `at`; the first time counts. */
	started(id: string, at: number): void {
		if (!this.#started.has(id)) this.#started.set(id, at);
	}

	/** When call `id` started, as well as known. */
	startOf(id: string): number | undefined {
		const call = this.#calls.get(id);
		if (call?.ended !== undefined && call.tookMs !== undefined) return call.ended - call.tookMs;
		const seen = this.#started.get(id);
		if (seen !== undefined || call?.by === undefined) return seen;
		// Not seen to start: right after its message, unless it may have waited for another call of it.
		const others = this.#messages.get(call.by)?.steps ?? [];
		return others.some((other) => other !== id && this.#calls.get(other)?.ended !== undefined)
			? undefined
			: call.made;
	}

	/** What `row` shows; `undefined` when its entry was never seen, nothing in it when the row has no time. */
	of(row: RowName): RowTimes | undefined {
		const call = callOf(row);
		if (call !== undefined) {
			const known = this.#calls.get(call);
			if (known === undefined) return undefined;
			const at = this.startOf(call);
			return {
				...(at === undefined ? {} : { at }),
				...(known.tookMs === undefined ? {} : { tookMs: known.tookMs }),
			};
		}
		// A message's start, also for its text: when that began isn't recorded.
		const answer = /^(?:a|run:[tw]):(\d+)/.exec(row.key.startsWith("a:") ? row.key : row.anchor);
		if (answer !== null) return { at: Number(answer[1]) };
		const entry = entryOf(row);
		if (entry === undefined) return {};
		if (!this.#entries.has(entry)) return undefined;
		const at = this.#entries.get(entry);
		return at === undefined ? {} : { at };
	}

	/**
	 * The page of entries to ask for the first of `rows` never seen that `asked` doesn't hold yet: the transcript holds
	 * more than the conversation's live window once a person scrolls up. From the nearest row before it with a known
	 * entry, else back from the nearest after it, so each page brings the next one closer.
	 */
	missing(rows: readonly RowName[], asked: ReadonlySet<string>): Missing | undefined {
		let before: number | undefined;
		for (const [index, row] of rows.entries()) {
			const entry = this.#entryOf(row);
			if (this.of(row) === undefined) {
				const from = entry ?? before;
				let page: Missing | undefined;
				if (from !== undefined) page = { minEntry: from, order: "ascending" };
				else {
					const next = rows.slice(index + 1).find((each) => this.#entryOf(each) !== undefined);
					if (next !== undefined) page = { maxEntry: this.#entryOf(next)!, order: "descending" };
				}
				if (page !== undefined && !asked.has(missingKey(page))) return page;
			}
			if (row.key.startsWith("act:") && !/^act:(?:edge$|gap:)/.test(row.key) && this.blockOf(row)?.cut) {
				const page: Missing = { maxEntry: Math.min(...this.#entries.keys()), order: "descending" };
				if (!asked.has(missingKey(page))) return page;
			}
			before = entry ?? before;
		}
		return undefined;
	}

	#entryOf(row: RowName): number | undefined {
		const call = callOf(row);
		return call === undefined ? entryOf(row) : this.#calls.get(call)?.entry;
	}
}

export const missingKey = (page: Missing): string => `${page.minEntry ?? ""}-${page.maxEntry ?? ""}`;

/** The tool call a row stands for: its own row, or a run's line by its last step. */
export function callOf(row: RowName): string | undefined {
	const own = /^[sc]:(.+)$/s.exec(row.key);
	if (own !== null) return own[1];
	return /^run:(?![tw]:\d+$)(.+)$/s.exec(row.anchor)?.[1];
}

/** The entry a row names itself. */
function entryOf(row: RowName): number | undefined {
	const id = /^(?:th|e|m|stop|fail):(\d+)$/.exec(row.key)?.[1] ?? /^entry:(\d+)$/.exec(row.anchor)?.[1];
	return id === undefined ? undefined : Number(id);
}

/** The step row `key` shows last, where it is one of a message's (an entry's row ends a line by itself). */
function stepBefore(key: string): string | undefined {
	const answer = /^a:(\d+)/.exec(key)?.[1];
	if (answer !== undefined) return `w:${answer}`;
	return /^(?:s|c|r|rn):(.+)$/s.exec(key)?.[1] ?? /^n:(.+)\/c[^/]*$/s.exec(key)?.[1];
}

/** How long `spans` last together, overlaps counted once. */
function lengthOf(spans: readonly Span[]): number {
	let length = 0;
	let reached = Number.NEGATIVE_INFINITY;
	for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
		length += Math.max(0, end - Math.max(start, reached));
		reached = Math.max(reached, end);
	}
	return length;
}

/** `parts` of `total` as texts in its precision, rounded so that they add up to what the total shows. */
export function partTexts(total: number, parts: readonly number[]): readonly string[] {
	const unit = total < 1000 ? 1 : total < 10_000 ? 100 : 1000;
	const units = parts.map((part) => Math.floor(part / unit));
	let left = Math.floor(total / unit) - units.reduce((sum, part) => sum + part, 0);
	const byRest = parts.map((part, index) => ({ index, rest: part % unit })).sort((a, b) => b.rest - a.rest);
	for (const { index } of byRest) if (left-- > 0) units[index]!++;
	return units.map((count) => (unit === 1000 ? elapsedText(count * unit) : tookText(count * unit)));
}

const two = (value: number) => String(value).padStart(2, "0");

/** How long a finished call took: `85ms`, `3.2s`, `42s`, `3m 05s`, `62m 05s`, as the steps view writes it. */
export function tookText(ms: number): string {
	if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
	if (ms < 10_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
	return elapsedText(ms);
}

/** How long a running call has been going, in whole seconds. */
export function elapsedText(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds}s`;
	return `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
}

/** A moment in the reader's time zone: its day, and its time with and without seconds. */
export function clockOf(at: number): { readonly day: string; readonly long: string; readonly short: string } {
	const date = new Date(at);
	const short = `${two(date.getHours())}:${two(date.getMinutes())}`;
	return {
		day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
		long: `${short}:${two(date.getSeconds())}`,
		short,
	};
}
