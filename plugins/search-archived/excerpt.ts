// A result's excerpt cut into plain and matching parts, starting near the first match so two lines always show it.

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;

/** The most text kept before the first match. */
const LEAD = 60;

export type Part = { readonly at: number; readonly text: string; readonly match: boolean };

/** `snippet`'s parts; a word matches when `fold` makes it one of the query's words. */
export function excerpt(snippet: string, query: string, fold: (word: string) => string): readonly Part[] {
	const wanted = new Set((query.match(WORD) ?? []).map(fold));
	const matches = [...snippet.matchAll(WORD)].filter(([word]) => wanted.has(fold(word)));
	const first = matches[0]?.index ?? 0;
	const cut = first > LEAD ? snippet.indexOf(" ", first - LEAD) + 1 : 0;
	const start = cut > first ? first : cut;
	const parts: Part[] = start > 0 ? [{ at: -1, text: "…", match: false }] : [];
	let at = start;
	for (const { 0: word, index } of matches) {
		if (index > at) parts.push({ at, text: snippet.slice(at, index), match: false });
		parts.push({ at: index, text: word, match: true });
		at = index + word.length;
	}
	if (at < snippet.length) parts.push({ at, text: snippet.slice(at), match: false });
	return parts;
}
