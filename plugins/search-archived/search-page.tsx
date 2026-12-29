// The Search messages page: matches in live and archived sessions as the server ranked them, below a line saying how much
// of what was found is shown.

import { SearchDialog } from "@earendil-works/elanor-react";
import { QUERY_MAX, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ArchiveIcon, ChatBubbleIcon, useAction, useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { type Found, type Hit, MessageSearch } from "./contract.ts";
import { MessageExcerpt, usePhrases } from "./message-excerpt.tsx";
import { messages } from "./messages.ts";
import { restoreHref } from "./restore-hold.tsx";
import { Failed, Note, ResultContent } from "./result-parts.tsx";

/** The most results shown. */
const LIMIT = 100;
const DEBOUNCE_MS = 200;

export function SearchPage() {
	const { t } = useMessages(messages);
	const input = useCommandMenuQuery().trim();
	const tooLong = input.length > QUERY_MAX;
	const query = tooLong ? "" : input;
	const { answer, retry } = useSearch(query);
	const phrases = usePhrases(query);

	if (query === "") return <Note text={tooLong ? t("tooLong", QUERY_MAX) : t("idle")} />;
	if (answer === "loading") return <Note text={t("searching")} />;
	if (answer === "failed") return <Failed retry={retry} text={t("unavailable")} />;
	const { hits, sessions, cut } = answer;
	if (hits.length === 0) return <Note text={t("empty")} />;
	const shown = new Set(hits.map(({ session }) => session)).size;
	return (
		<>
			<SearchDialog.Status>{t("found", hits.length, shown, sessions, cut)}</SearchDialog.Status>
			<CommandGroup title={messages.message("found", hits.length, shown, sessions, cut)}>
				{hits.map((hit) => (
					<Result hit={hit} key={`${hit.session}/${hit.conversation}/${hit.entry}`} phrases={phrases} />
				))}
			</CommandGroup>
		</>
	);
}

/** The answer to `query` as asked last: an earlier answer to the same words never stands in for it. */
function useSearch(query: string): { readonly answer: Found | "loading" | "failed"; readonly retry: () => void } {
	const [attempt, setAttempt] = useState(0);
	const [released, setReleased] = useState(false);
	const hold = useHeld(MessageSearch, released ? undefined : {}, []);
	const search = hold.kind === "ready" ? hold.held.plain.search : undefined;
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	const request = useMemo(
		() => (query === "" || search === undefined ? undefined : { query, search, attempt }),
		[query, search, attempt],
	);
	const [settled, setSettled] = useState<{ readonly request: typeof request; readonly answer: Found | "failed" }>();
	useEffect(() => {
		if (released) setReleased(false);
	}, [released]);
	useEffect(() => {
		if (request === undefined) return;
		const abort = new AbortController();
		const timer = setTimeout(() => {
			void run((ctx) =>
				request.search({ query: request.query, limit: LIMIT }, withAbortSignal(abort.signal, ctx)),
			).then((result) => {
				if (abort.signal.aborted) return;
				setSettled({ request, answer: result.kind === "done" ? result.value : "failed" });
			});
		}, DEBOUNCE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [request]);
	const retry = () => {
		// A hold that failed is asked anew only once let go of.
		if (search === undefined) setReleased(true);
		setAttempt((n) => n + 1);
	};
	if (hold.kind === "failed" || hold.kind === "unavailable") return { answer: "failed", retry };
	return { answer: request !== undefined && settled?.request === request ? settled.answer : "loading", retry };
}

function Result({ hit, phrases }: { readonly hit: Hit; readonly phrases: ReturnType<typeof usePhrases> }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const archived = hit.archivedIn !== null;
	const content = (
		<ResultContent
			archived={archived}
			at={hit.messageAt}
			context={hit.path}
			icon={archived ? <ArchiveIcon /> : <ChatBubbleIcon />}
			title={hit.title}
		>
			<MessageExcerpt phrases={phrases} snippet={hit.snippet} />
		</ResultContent>
	);
	if (archived)
		return (
			<SearchDialog.Result
				aria-description={t("restores")}
				data-search-archived-hit=""
				href={restoreHref(links, hit.session, hit)}
				title={t("restores")}
			>
				{content}
			</SearchDialog.Result>
		);
	return (
		<TranscriptEntryLink conversation={hit.conversation} entry={hit.entry} session={hit.session}>
			{(href) => (
				<SearchDialog.Result data-pi-roam-reactivate="" data-search-hit="" href={href}>
					{content}
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}
