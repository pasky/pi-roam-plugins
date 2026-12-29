// Every archived session whose name matches: the page behind Cmd+K's Archived sessions…, for when the menu's few aren't
// enough. Without a query it lists the whole archive.

import { Button, SearchDialog, Stack, Text } from "@earendil-works/elanor-react";
import { ArchiveIcon, type Command, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandResultContent, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { matching, useArchivedNames } from "./names.ts";
import { searchArchivedPlugin } from "./plugin.ts";
import { RestoreView } from "./restore-hold.tsx";
import { Failed, Note } from "./result-parts.tsx";

export const FindArchived: Command = {
	id: searchArchivedPlugin.id("find-archived"),
	title: messages.message("findArchived"),
	icon: ArchiveIcon,
	// Below Search messages…, which Enter runs where no name matches.
	priority: -1,
	forQuery: {
		title: (query) => messages.message("findArchivedFor", query),
		placeholder: messages.message("namePlaceholder"),
	},
};

/** How many rows are drawn, and added by More. */
const ROWS = 200;

export function ArchivedPage() {
	const { t, locale } = useMessages(messages);
	const when = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
	const links = useLinks();
	const query = useCommandMenuQuery().trim();
	const answer = useArchivedNames(true);
	const [more, setMore] = useState({ query, rows: ROWS });
	const rows = more.query === query ? more.rows : ROWS;
	if (answer.kind === "failed") return <Failed retry={answer.retry} text={t("namesFailed")} />;
	if (answer.kind === "loading") return <Note text={t("searching")} />;
	const found = query === "" ? answer.names.map((each) => ({ ...each, score: 0 })) : matching(answer.names, query);
	if (found.length === 0) return <Note text={t("noNames")} />;
	const shown = found.slice(0, rows);
	return (
		<>
			<SearchDialog.Status>{t("names", shown.length, found.length)}</SearchDialog.Status>
			<CommandGroup title={messages.message("names", shown.length, found.length)}>
				{shown.map(({ session, name, place, archivedAt }) => (
					<SearchDialog.Result
						aria-description={t("restores")}
						data-search-archived-name=""
						href={links.href({ kind: "workspace", workspace: session }, { kind: "view", view: RestoreView })}
						key={session}
						title={t("restores")}
					>
						<CommandResultContent icon={<ArchiveIcon />}>
							<Stack align="stretch" gap="xxSmall">
								{/* Whole, over several lines: many names differ only at their end. */}
								<Text>{name || t("session")}</Text>
								<Text>
									<SearchDialog.ResultContext>
										{[t("archivedAt", when.format(archivedAt)), place]
											.filter((part) => part !== "")
											.join(" · ")}
									</SearchDialog.ResultContext>
								</Text>
							</Stack>
						</CommandResultContent>
					</SearchDialog.Result>
				))}
			</CommandGroup>
			{found.length > rows ? (
				<SearchDialog.Message>
					<Button density="compact" hierarchy="secondary" onClick={() => setMore({ query, rows: rows + ROWS })}>
						{t("more")}
					</Button>
				</SearchDialog.Message>
			) : null}
		</>
	);
}
