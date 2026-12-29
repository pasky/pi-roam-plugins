// Every archived session whose name matches: the page behind Cmd+K's Archived sessions…, for when the menu's few aren't
// enough. Without a query it lists the whole archive.

import { SearchDialog } from "@earendil-works/elanor-react";
import { ArchiveIcon, type Command, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { messages } from "./messages.ts";
import { matching, useArchivedNames } from "./names.ts";
import { searchArchivedPlugin } from "./plugin.ts";
import { RestoreView } from "./restore-hold.tsx";
import { Failed, Note, ResultContent } from "./result-parts.tsx";

export const FindArchived: Command = {
	id: searchArchivedPlugin.id("find-archived"),
	title: messages.message("findArchived"),
	icon: ArchiveIcon,
	forQuery: {
		title: (query) => messages.message("findArchivedFor", query),
		placeholder: messages.message("namePlaceholder"),
	},
};

/** The most rows drawn. */
const ROWS_MAX = 200;

export function ArchivedPage() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const query = useCommandMenuQuery().trim();
	const answer = useArchivedNames(true);
	if (answer.kind === "failed") return <Failed retry={answer.retry} text={t("namesFailed")} />;
	if (answer.kind === "loading") return <Note text={t("searching")} />;
	const found = query === "" ? answer.names.map((each) => ({ ...each, score: 0 })) : matching(answer.names, query);
	if (found.length === 0) return <Note text={t("noNames")} />;
	const shown = found.slice(0, ROWS_MAX);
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
						<ResultContent
							archived={false}
							at={archivedAt}
							context={place === "" ? [] : [place]}
							icon={<ArchiveIcon />}
							title={name}
						/>
					</SearchDialog.Result>
				))}
			</CommandGroup>
		</>
	);
}
