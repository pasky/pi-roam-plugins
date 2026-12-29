// The order of matches: each session's best one before any session's second.

type OfSession = { readonly session: string };

/** `hits` (best first) split into each session's best and all the others, both in their order. */
export function bySession<T extends OfSession>(hits: readonly T[]): { readonly best: T[]; readonly more: T[] } {
	const seen = new Set<string>();
	const best: T[] = [];
	const more: T[] = [];
	for (const hit of hits) {
		(seen.has(hit.session) ? more : best).push(hit);
		seen.add(hit.session);
	}
	return { best, more };
}

/** Two rankings as one: they come without scores to compare, so they take turns, sessions' best matches first. */
export function interleaved<T extends OfSession>(a: readonly T[], b: readonly T[]): T[] {
	const [first, second] = [bySession(a), bySession(b)];
	return [...turns(first.best, second.best), ...turns(first.more, second.more)];
}

function turns<T>(a: readonly T[], b: readonly T[]): T[] {
	return Array.from({ length: Math.max(a.length, b.length) }, (_, at) => [
		...a.slice(at, at + 1),
		...b.slice(at, at + 1),
	]).flat();
}
