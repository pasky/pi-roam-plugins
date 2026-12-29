// The Search messages page: Pi Roam's own matches in live sessions and ours in archived ones, each session's best first,
// so one chat full of the word doesn't push the others out of sight. An archived session
// can't be read, so picking its message restores the session first, as the sidebar's Archive does.

import { Button, Marker, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { foldName, Pi, QUERY_MAX, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type SearchHit, SessionSearch } from "@earendil-works/pi-roam/v1/search";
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
import { CommandResultContent, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { type ArchivedHit, ArchivedSearch } from "./contract.ts";
import { excerpt } from "./excerpt.ts";
import { messages } from "./messages.ts";
import { interleaved } from "./order.ts";

/** The most the index ranks at once. */
const LIMIT = 100;
/** The most results drawn. */
const SHOWN = 72;
const DEBOUNCE_MS = 200;
const PARENT_READ = ["info"] as const;

type Result =
	| { readonly kind: "live"; readonly session: string; readonly hit: SearchHit }
	| { readonly kind: "archived"; readonly session: string; readonly hit: ArchivedHit };
type Answer = { readonly query: string; readonly attempt: number; readonly found: readonly Result[] | undefined };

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
	if (answer.found.length === 0) return <Note text={t("empty")} />;
	return (
		<>
			<SearchDialog.Status>{t("results", answer.found.length)}</SearchDialog.Status>
			{answer.found.map((result) =>
				result.kind === "live" ? (
					<LiveResult hit={result.hit} key={keyOf(result.hit)} query={query} />
				) : (
					<ArchivedResult hit={result.hit} key={keyOf(result.hit)} query={query} />
				),
			)}
		</>
	);
}

/** The answer to this very query and attempt; none while it is out. */
function useSearch(query: string, attempt: number): Answer | undefined {
	const live = useHeld(SessionSearch, {}, []);
	const archived = useHeld(ArchivedSearch, {}, []);
	const searchLive = live.kind === "ready" ? live.held.plain.search : undefined;
	const searchArchived = archived.kind === "ready" ? archived.held.plain.search : undefined;
	const lost = [live, archived].some(({ kind }) => kind === "failed" || kind === "unavailable");
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	const [answer, setAnswer] = useState<Answer>();
	useEffect(() => {
		if (query === "" || searchLive === undefined || searchArchived === undefined) return;
		const abort = new AbortController();
		const timer = setTimeout(() => {
			void run(async (ctx) => {
				const asked = withAbortSignal(abort.signal, ctx);
				const [live, archived] = await Promise.all([
					searchLive({ query, limit: LIMIT }, asked),
					searchArchived({ query, limit: LIMIT }, asked),
				]);
				return interleaved(
					live.map((hit): Result => ({ kind: "live", session: hit.session, hit })),
					archived.map((hit): Result => ({ kind: "archived", session: hit.session, hit })),
				).slice(0, SHOWN);
			}).then((result) => {
				if (abort.signal.aborted) return;
				setAnswer({ query, attempt, found: result.kind === "done" ? result.value : undefined });
			});
		}, DEBOUNCE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [query, attempt, searchLive, searchArchived]);
	if (lost) return { query, attempt, found: undefined };
	return answer?.query === query && answer.attempt === attempt ? answer : undefined;
}

function LiveResult({ hit, query }: { readonly hit: SearchHit; readonly query: string }) {
	const path = hit.place.path.filter(({ kind, name }) => kind !== Pi.name && name).map(({ name }) => name);
	return (
		<TranscriptEntryLink conversation={hit.conversation} entry={hit.entry} session={hit.session}>
			{(href) => (
				<SearchDialog.Result data-pi-roam-reactivate="" data-search-hit="" href={href}>
					<Content context={path} hit={hit} icon={<ChatBubbleIcon />} query={query} title={hit.place.title} />
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}

function ArchivedResult({ hit, query }: { readonly hit: ArchivedHit; readonly query: string }) {
	const { t } = useMessages(messages);
	const parent = useWorkspace(hit.parent, PARENT_READ);
	const held = parent.kind === "ready" ? parent.held : undefined;
	const action = useAction(held);
	const info = held?.data.info;
	const move = held?.can.move;
	const place = info === undefined || info.kind === Pi.name || !info.name ? [] : [info.name];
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
					<Content
						context={[t("archived"), ...place]}
						hit={hit}
						icon={<ArchiveIcon />}
						query={query}
						title={hit.title}
					/>
					{action.error === undefined ? null : <ErrorLine text={action.error} />}
				</SearchDialog.Result>
			)}
		</TranscriptEntryLink>
	);
}

function Content(props: {
	readonly hit: Pick<SearchHit, "messageAt" | "snippet">;
	readonly icon: ReactNode;
	readonly title: string;
	readonly context: readonly string[];
	readonly query: string;
}) {
	const { t } = useMessages(messages);
	const title = props.title || t("session");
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

const keyOf = (hit: Pick<SearchHit, "session" | "conversation" | "entry">) =>
	`${hit.session}/${hit.conversation}/${hit.entry}`;
