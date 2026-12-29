// The Search messages page: matches in live and archived sessions as the server ranked them, below a line saying how much
// of what was found is shown. An archived session can't be read, so picking its message restores the session first, as
// the sidebar's Archive does.

import { Button, Marker, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { foldName, QUERY_MAX, type WorkspaceId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	ChatBubbleIcon,
	ErrorLine,
	navigate,
	useAction,
	useHeld,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandResultContent, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { type Found, type Hit, MessageSearch } from "./contract.ts";
import { excerpt } from "./excerpt.ts";
import { messages } from "./messages.ts";

/** The most results shown. */
const LIMIT = 100;
const DEBOUNCE_MS = 200;
const NO_READ = [] as const;

type Answer = { readonly query: string; readonly attempt: number; readonly found: Found | undefined };

export function SearchPage() {
	const { t } = useMessages(messages);
	const input = useCommandMenuQuery().trim();
	const tooLong = input.length > QUERY_MAX;
	const query = tooLong ? "" : input;
	const [attempt, setAttempt] = useState(0);
	const answer = useSearch(query, attempt);

	if (query === "") return <Note text={tooLong ? t("tooLong", QUERY_MAX) : t("idle")} />;
	if (answer === undefined) return <Note text={t("searching")} />;
	if (answer.found === undefined)
		return (
			<SearchDialog.Message role="status">
				{t("unavailable")}
				<Button density="compact" hierarchy="secondary" onClick={() => setAttempt((n) => n + 1)}>
					{t("retry")}
				</Button>
			</SearchDialog.Message>
		);
	const { hits, sessions, cut } = answer.found;
	if (hits.length === 0) return <Note text={t("empty")} />;
	const shown = new Set(hits.map(({ session }) => session)).size;
	return (
		<CommandGroup
			title={
				cut
					? messages.message("best", hits.length, shown, sessions)
					: messages.message("all", hits.length, sessions)
			}
		>
			{hits.map((hit) =>
				hit.archivedIn === null ? (
					<LiveResult hit={hit} key={keyOf(hit)} query={query} />
				) : (
					<ArchivedResult hit={hit} key={keyOf(hit)} parent={hit.archivedIn} query={query} />
				),
			)}
		</CommandGroup>
	);
}

/** The answer to this very query and attempt; none while it is out. */
function useSearch(query: string, attempt: number): Answer | undefined {
	const hold = useHeld(MessageSearch, {}, []);
	const search = hold.kind === "ready" ? hold.held.plain.search : undefined;
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	const [answer, setAnswer] = useState<Answer>();
	useEffect(() => {
		if (query === "" || search === undefined) return;
		const abort = new AbortController();
		const timer = setTimeout(() => {
			void run((ctx) => search({ query, limit: LIMIT }, withAbortSignal(abort.signal, ctx))).then((result) => {
				if (abort.signal.aborted) return;
				setAnswer({ query, attempt, found: result.kind === "done" ? result.value : undefined });
			});
		}, DEBOUNCE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [query, attempt, search]);
	if (hold.kind === "failed" || hold.kind === "unavailable") return { query, attempt, found: undefined };
	return answer?.query === query && answer.attempt === attempt ? answer : undefined;
}

function LiveResult({ hit, query }: { readonly hit: Hit; readonly query: string }) {
	return (
		<TranscriptEntryLink conversation={hit.conversation} entry={hit.entry} session={hit.session}>
			{(href) => (
				<SearchDialog.Result data-pi-roam-reactivate="" data-search-hit="" href={href}>
					<Content context={hit.path} hit={hit} icon={<ChatBubbleIcon />} query={query} />
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}

function ArchivedResult(props: { readonly hit: Hit; readonly parent: WorkspaceId; readonly query: string }) {
	const { hit, query } = props;
	const { t } = useMessages(messages);
	const parent = useWorkspace(props.parent, NO_READ);
	const held = parent.kind === "ready" ? parent.held : undefined;
	const action = useAction(held);
	const move = held?.can.move;
	return (
		<TranscriptEntryLink conversation={hit.conversation} entry={hit.entry} session={hit.session}>
			{(href) => (
				<SearchDialog.Result
					data-search-archived-hit=""
					href={href}
					onClick={(event) => {
						event.preventDefault();
						if (move === undefined) return;
						void action.run(async (ctx) => {
							await move.archiveWorkspace({ workspace: hit.session, archived: false }, ctx);
							// Closes the menu too.
							navigate(href);
						});
					}}
					title={move === undefined ? undefined : t("restores")}
				>
					<Content context={[t("archived"), ...hit.path]} hit={hit} icon={<ArchiveIcon />} query={query} />
					{action.error === undefined ? null : <ErrorLine text={action.error} />}
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}

function Content(props: {
	readonly hit: Hit;
	readonly icon: ReactNode;
	readonly context: readonly string[];
	readonly query: string;
}) {
	const { t } = useMessages(messages);
	const title = props.hit.title || t("session");
	const context = props.context.length === 0 ? "" : ` · ${props.context.join(" / ")}`;
	return (
		<CommandResultContent icon={props.icon} timestamp={props.hit.messageAt}>
			<Stack align="stretch" gap="xxSmall">
				<Text render={<Marker.Label />} title={title + context}>
					{title}
					{context && <SearchDialog.ResultContext>{context}</SearchDialog.ResultContext>}
				</Text>
				<Text>
					<SearchDialog.ResultExcerpt>
						{excerpt(props.hit.snippet, props.query, foldName).map(({ at, text, match }) =>
							match ? (
								<Text key={at} render={<span />}>
									<Strong>{text}</Strong>
								</Text>
							) : (
								text
							),
						)}
					</SearchDialog.ResultExcerpt>
				</Text>
			</Stack>
		</CommandResultContent>
	);
}

function Note({ text }: { readonly text: string }) {
	return <SearchDialog.Message role="status">{text}</SearchDialog.Message>;
}

const keyOf = (hit: Hit) => `${hit.session}/${hit.conversation}/${hit.entry}`;
