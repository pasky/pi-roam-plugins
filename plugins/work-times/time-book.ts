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

type Call = {
	/** The entry that told of it last. */
	readonly entry: number;
	/** When the answer that made it was complete: the earliest it can have started. */
	readonly made?: number;
	readonly ended?: number;
	readonly tookMs?: number;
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
	/** Answers' texts by their message's start, which their rows' keys carry. */
	readonly #answers = new Map<number, number>();
	/** When calls were seen to start. */
	readonly #started = new Map<string, number>();
	/** When the newest message seen was complete. */
	#latest: number | undefined;

	add(entries: readonly EntryRecord[]): void {
		for (const entry of entries) {
			if (this.#entries.has(entry.id)) continue;
			const message = entry.model?.[0] as StoredMessage | undefined;
			this.#entries.set(entry.id, message?.timestamp);
			if (message?.timestamp === undefined) continue;
			// A result's timestamp is its end already.
			const end = message.timestamp + (message.role === "assistant" ? (message.durationMs ?? 0) : 0);
			this.#latest = Math.max(this.#latest ?? end, end);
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
	}

	#assistant(entry: number, start: number, message: StoredMessage): void {
		const end = start + (message.durationMs ?? 0);
		const parts = Array.isArray(message.content) ? (message.content as { type?: string; id?: string }[]) : [];
		// Text after a thought came at the message's end rather than its start, where the thought already stands.
		this.#answers.set(start, parts.some((part) => part.type === "thinking") ? end : start);
		for (const part of parts) {
			if (part.type !== "toolCall" || part.id === undefined) continue;
			this.#calls.set(part.id, { entry, ...this.#calls.get(part.id), made: end });
		}
	}

	/**
	 * When the step going on began: `shown`, the call the working line shows, while it is among the `running` ones; else
	 * the running one that began first; else the message being written (`writing`); else the end of what came last.
	 */
	stepStart(shown: string | undefined, running: ReadonlySet<string>, writing: number | undefined): number | undefined {
		if (shown !== undefined && running.has(shown)) return this.startOf(shown);
		const starts = [...running].map((id) => this.startOf(id)).filter((at) => at !== undefined);
		if (starts.length > 0) return Math.min(...starts);
		return writing ?? this.#latest;
	}

	/** Call `id` was seen to start at `at`; the first time counts. */
	started(id: string, at: number): void {
		if (!this.#started.has(id)) this.#started.set(id, at);
	}

	/** When call `id` started, as well as known. */
	startOf(id: string): number | undefined {
		const call = this.#calls.get(id);
		if (call?.ended !== undefined && call.tookMs !== undefined) return call.ended - call.tookMs;
		return this.#started.get(id) ?? call?.made ?? call?.ended;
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
		const answer = /^(?:a|run:[tw]):(\d+)/.exec(row.key.startsWith("a:") ? row.key : row.anchor);
		if (answer !== null) {
			const start = Number(answer[1]);
			// Before its entry is seen (still streaming), its start will do.
			return { at: row.key.startsWith("a:") ? (this.#answers.get(start) ?? start) : start };
		}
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

const two = (value: number) => String(value).padStart(2, "0");

/** How long a finished call took: `85ms`, `3.2s`, `42s`, `3m 05s`, `1h 02m`. */
export function tookText(ms: number): string {
	if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
	if (ms < 10_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
	return elapsedText(ms);
}

/** How long a running call has been going, in whole seconds. */
export function elapsedText(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	if (seconds < 60) return `${seconds}s`;
	if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${two(seconds % 60)}s`;
	return `${Math.floor(seconds / 3600)}h ${two(Math.floor(seconds / 60) % 60)}m`;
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
