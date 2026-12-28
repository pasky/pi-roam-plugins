// The session numbers' rules: a session keeps its number while it lives, a new one takes the lowest free; and
// which number typed digits mean.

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

/** The digits typed so far as they stand after another, and the number they go to at once, if any. */
export type Typed = { readonly digits: string; readonly go: number | undefined };

/**
 * `digit` typed after `before`, among `numbers`: goes to a number once no longer one starts with it (1 waits while there
 * is a 15). Digits no number starts with start over from the last one typed.
 */
export function typedNumber(numbers: readonly number[], before: string, digit: string): Typed {
	const starting = (digits: string) => numbers.filter((number) => String(number).startsWith(digits));
	const digits = [before + digit, digit].find((each) => starting(each).length > 0) ?? "";
	const left = starting(digits);
	return { digits, go: digits !== "" && left.length === 1 && String(left[0]) === digits ? left[0] : undefined };
}
