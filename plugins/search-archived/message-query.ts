// How the index splits words, copied from the private `message-query.ts` of `pi.search`: excerpts must mark what it matched.

// Both widths of the Japanese long vowel mark belong to the Common script, but work like kana here.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\uff70]/u;
// Marks alone are no gap: a decomposed kana's voicing mark or a variation selector belongs to its character.
const BEFORE_GAP = new RegExp(`(?<=${CJK.source})(?=\\p{M}*[^\\p{L}\\p{N}\\p{M}][^\\p{L}\\p{N}]*${CJK.source})`, "gu");

/** In the original text, an empty match at a real gap stands for GAP_TOKEN without changing highlight offsets. */
export const TOKEN = new RegExp(
	`${CJK.source}|${BEFORE_GAP.source}|(?!${CJK.source})[\\p{L}\\p{N}](?:(?!${CJK.source})[\\p{L}\\p{N}\\p{M}])*`,
	"gu",
);

/** Each term is a literal phrase. A NUL would end SQLite's MATCH expression mid-quote. */
export function messageTerms(query: string): readonly string[] {
	return query.replaceAll("\0", " ").match(/\S+/g) ?? [];
}
