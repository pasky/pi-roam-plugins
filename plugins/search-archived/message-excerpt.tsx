// A message's excerpt with its matches in bold, copied from `pi.search`'s private `message-results.tsx`: it measures
// whether the two lines shown would cut off the first match, and then starts there.

import { SearchDialog, Strong, Text } from "@earendil-works/elanor-react";
import { foldName } from "@earendil-works/pi-roam/v1";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { messageTerms, TOKEN } from "./message-query.ts";

type QueryPhrases = readonly (readonly string[])[];

/** The words of `query` as excerpts mark them. */
export function usePhrases(query: string): QueryPhrases {
	return useMemo(
		() =>
			messageTerms(query)
				.map((term) => (term.match(TOKEN) ?? []).map(foldName))
				.filter((phrase) => phrase.length > 0),
		[query],
	);
}

/** Keep the lead-in unless Elanor's two-line limit would cut off the first match. Retry it on a wider screen. */
export function MessageExcerpt({ snippet, phrases }: { readonly snippet: string; readonly phrases: QueryPhrases }) {
	const ref = useRef<HTMLSpanElement>(null);
	const [clippedAt, setClippedAt] = useState(0);
	useLayoutEffect(() => {
		const excerpt = ref.current;
		const match = excerpt?.querySelector("strong");
		if (!excerpt || !match) return;
		const fit = () => {
			if (clippedAt) {
				if (excerpt.clientWidth > clippedAt) setClippedAt(0);
			} else if (
				excerpt.scrollHeight > excerpt.clientHeight &&
				match.getBoundingClientRect().bottom > excerpt.getBoundingClientRect().bottom
			) {
				setClippedAt(excerpt.clientWidth);
			}
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(excerpt);
		return () => observer.disconnect();
	}, [clippedAt]);
	return (
		<Text>
			<SearchDialog.ResultExcerpt ref={ref} data-search-excerpt="">
				{highlightSnippet(snippet, phrases, clippedAt > 0)}
			</SearchDialog.ResultExcerpt>
		</Text>
	);
}

/** Keep the excerpt's secondary color around each bold, primary-color match. */
function highlightSnippet(snippet: string, phrases: QueryPhrases, fromMatch: boolean): ReactNode {
	const tokens = [...snippet.matchAll(TOKEN)].map((match) => ({
		word: foldName(match[0]),
		start: match.index,
		end: match.index + match[0].length,
	}));
	const ranges: { start: number; end: number }[] = [];
	for (const [at, { start }] of tokens.entries()) {
		for (const phrase of phrases) {
			if (!phrase.every((word, offset) => tokens[at + offset]?.word === word)) continue;
			const end = tokens[at + phrase.length - 1]!.end;
			const previous = ranges.at(-1);
			// Phrases can overlap. Keep one bold span so each character is rendered once.
			if (previous !== undefined && start < previous.end) previous.end = Math.max(previous.end, end);
			else ranges.push({ start, end });
		}
	}
	const parts: ReactNode[] = [];
	let cursor = 0;
	for (const { start, end } of ranges) {
		parts.push(
			fromMatch && cursor === 0 && start > 0 ? "…\u00a0" : snippet.slice(cursor, start),
			<Text key={start} render={<span />}>
				<Strong>{snippet.slice(start, end)}</Strong>
			</Text>,
		);
		cursor = end;
	}
	parts.push(snippet.slice(cursor));
	return parts;
}
