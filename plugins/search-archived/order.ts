// The order of matches: each session's best one before any session's second.

/** `hits` (best first) with each session's best moved before all the others, both in their order. */
export function bestOfEachFirst<T extends { readonly session: string }>(hits: readonly T[]): T[] {
	const seen = new Set<string>();
	const best: T[] = [];
	const more: T[] = [];
	for (const hit of hits) {
		(seen.has(hit.session) ? more : best).push(hit);
		seen.add(hit.session);
	}
	return [...best, ...more];
}
