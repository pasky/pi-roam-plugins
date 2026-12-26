// Intra-line (word-level) diff ranges for paired removed/added lines in edit diffs.

/** A half-open character range `[start, end)` changed within a single line. */
export type TextSpan = { readonly start: number; readonly end: number };

/** Tokenizes a line into words, whitespace runs, and single punctuation characters. */
const TOKEN = /\s+|[A-Za-z0-9_]+|./gu;

/** Maximum middle-section token count for full LCS DP (falls back to prefix/suffix span above this). */
const MAX_LCS_TOKENS = 400;

type Token = { readonly text: string; readonly start: number; readonly end: number };

function tokenize(line: string): Token[] {
	const tokens: Token[] = [];
	for (const match of line.matchAll(TOKEN)) {
		const text = match[0];
		const start = match.index;
		tokens.push({ text, start, end: start + text.length });
	}
	return tokens;
}

/** Merges adjacent or overlapping spans. */
function mergeSpans(spans: readonly TextSpan[]): readonly TextSpan[] {
	if (spans.length <= 1) return spans;
	const merged: TextSpan[] = [spans[0]!];
	for (let i = 1; i < spans.length; i++) {
		const next = spans[i]!;
		const prev = merged.at(-1)!;
		if (next.start <= prev.end) merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, next.end) };
		else merged.push(next);
	}
	return merged;
}

/**
 * Computes changed character spans for a paired `(oldLine, newLine)`.
 * Returns empty spans when the lines are identical or share no meaningful common tokens.
 */
export function pairIntraLineDiff(
	oldLine: string,
	newLine: string,
): { readonly oldSpans: readonly TextSpan[]; readonly newSpans: readonly TextSpan[] } {
	if (oldLine === newLine || oldLine === "" || newLine === "") return { oldSpans: [], newSpans: [] };
	const a = tokenize(oldLine);
	const b = tokenize(newLine);

	let prefix = 0;
	while (prefix < a.length && prefix < b.length && a[prefix]!.text === b[prefix]!.text) prefix++;

	let suffix = 0;
	while (
		suffix < a.length - prefix &&
		suffix < b.length - prefix &&
		a[a.length - 1 - suffix]!.text === b[b.length - 1 - suffix]!.text
	) {
		suffix++;
	}

	const aMid = a.slice(prefix, a.length - suffix);
	const bMid = b.slice(prefix, b.length - suffix);

	const oldChanged: TextSpan[] = [];
	const newChanged: TextSpan[] = [];
	let commonNonSpace = 0;

	for (let i = 0; i < prefix; i++) if (a[i]!.text.trim() !== "") commonNonSpace += a[i]!.text.length;
	for (let i = 0; i < suffix; i++) {
		const tok = a[a.length - 1 - i]!;
		if (tok.text.trim() !== "") commonNonSpace += tok.text.length;
	}

	if (aMid.length * bMid.length > MAX_LCS_TOKENS * MAX_LCS_TOKENS) {
		if (aMid.length > 0) oldChanged.push({ start: aMid[0]!.start, end: aMid.at(-1)!.end });
		if (bMid.length > 0) newChanged.push({ start: bMid[0]!.start, end: bMid.at(-1)!.end });
	} else if (aMid.length > 0 || bMid.length > 0) {
		const m = aMid.length;
		const n = bMid.length;
		const width = n + 1;
		const dp = new Uint16Array((m + 1) * width);
		for (let i = m - 1; i >= 0; i--) {
			const row = i * width;
			const nextRow = (i + 1) * width;
			const ai = aMid[i]!.text;
			for (let j = n - 1; j >= 0; j--) {
				dp[row + j] =
					ai === bMid[j]!.text ? dp[nextRow + j + 1]! + 1 : Math.max(dp[nextRow + j]!, dp[row + j + 1]!);
			}
		}
		let i = 0;
		let j = 0;
		while (i < m && j < n) {
			if (aMid[i]!.text === bMid[j]!.text) {
				if (aMid[i]!.text.trim() !== "") commonNonSpace += aMid[i]!.text.length;
				i++;
				j++;
			} else if (dp[(i + 1) * width + j]! >= dp[i * width + (j + 1)]!) {
				oldChanged.push({ start: aMid[i]!.start, end: aMid[i]!.end });
				i++;
			} else {
				newChanged.push({ start: bMid[j]!.start, end: bMid[j]!.end });
				j++;
			}
		}
		while (i < m) {
			oldChanged.push({ start: aMid[i]!.start, end: aMid[i]!.end });
			i++;
		}
		while (j < n) {
			newChanged.push({ start: bMid[j]!.start, end: bMid[j]!.end });
			j++;
		}
	}

	const totalNonSpace = oldLine.replace(/\s+/g, "").length + newLine.replace(/\s+/g, "").length;
	// Require some meaningful shared content so completely unrelated lines stay clean.
	if (totalNonSpace === 0 || (commonNonSpace * 2) / totalNonSpace < 0.2) {
		return { oldSpans: [], newSpans: [] };
	}

	return { oldSpans: mergeSpans(oldChanged), newSpans: mergeSpans(newChanged) };
}

/**
 * Computes intra-line diff spans for each line index in a diff, pairing contiguous remove/add blocks.
 */
export function computeIntraLineDiffs(
	kinds: readonly ("add" | "remove" | "hunk" | "same")[],
	contents: readonly string[],
): readonly (readonly TextSpan[])[] {
	const result: (readonly TextSpan[])[] = kinds.map(() => []);
	let i = 0;
	while (i < kinds.length) {
		if (kinds[i] !== "remove") {
			i++;
			continue;
		}
		const removeStart = i;
		while (i < kinds.length && kinds[i] === "remove") i++;
		const removeEnd = i;
		const addStart = i;
		while (i < kinds.length && kinds[i] === "add") i++;
		const addEnd = i;

		const removeCount = removeEnd - removeStart;
		const addCount = addEnd - addStart;
		// Pair 1-to-1 when block sizes match (or when a single line is replaced with a nearby line).
		if (addCount === 0) continue;
		const pairs = removeCount === addCount ? removeCount : Math.min(removeCount, addCount);
		if (removeCount !== addCount && pairs > 3) continue;
		for (let offset = 0; offset < pairs; offset++) {
			const { oldSpans, newSpans } = pairIntraLineDiff(
				contents[removeStart + offset]!,
				contents[addStart + offset]!,
			);
			result[removeStart + offset] = oldSpans;
			result[addStart + offset] = newSpans;
		}
	}
	return result;
}
