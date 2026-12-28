// The session numbers' rules: a session keeps its number while it lives, a new one takes the lowest free; and which
// sessions typing in the jump list shows or goes to.

import { int, obj, SessionId, type Static } from "@earendil-works/pi-roam/v1";

/** A live session's number. */
export const SessionNumber = obj({ session: SessionId, number: int({ min: 1 }) });

/** A live session's number (see `SessionNumber`). */
export type SessionNumber = Static<typeof SessionNumber>;

/** `numbers` for the sessions `live`: the others' numbers are free again, the unnumbered get the lowest free in turn. */
export function renumbered(numbers: readonly SessionNumber[], live: readonly SessionId[]): SessionNumber[] {
	const lives = new Set(live);
	const kept = numbers.filter(({ session }) => lives.has(session));
	const numbered = new Set(kept.map(({ session }) => session));
	const taken = new Set(kept.map(({ number }) => number));
	let next = 1;
	for (const session of live) {
		if (numbered.has(session)) continue;
		while (taken.has(next)) next++;
		taken.add(next);
		kept.push({ session, number: next });
	}
	return kept;
}

/** What typing `query` in the jump list shows, and the session it goes to at once, if any. */
export type Jump<T> = { readonly shown: readonly T[]; readonly go: T | undefined };

/**
 * Digits pick by number: the sessions whose number starts with them, lowest first, so Enter takes an exact one; one that
 * no longer number starts with goes at once (15 waits for no more while there is no 150). Other text filters by name.
 */
export function jumpOf<T extends { readonly number: number; readonly name: string; readonly place: string }>(
	entries: readonly T[],
	query: string,
): Jump<T> {
	const typed = query.trim().toLowerCase();
	const sorted = [...entries].sort((a, b) => a.number - b.number);
	if (!/^\d+$/.test(typed)) {
		const words = typed.split(/\s+/);
		const matches = ({ name, place }: T) => {
			const text = `${name} ${place}`.toLowerCase();
			return words.every((word) => text.includes(word));
		};
		return { shown: sorted.filter(matches), go: undefined };
	}
	const shown = sorted.filter(({ number }) => String(number).startsWith(typed));
	const only = shown.length === 1 ? shown[0] : undefined;
	return { shown, go: only !== undefined && String(only.number) === typed ? only : undefined };
}
