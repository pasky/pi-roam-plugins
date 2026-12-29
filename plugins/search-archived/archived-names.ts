// Archived sessions among the names Cmd+K and the sidebar's search button find. The menu opens what a source names by
// its address alone, so ours carries a view id of our own, `RestoreView`: `RestoreHold` sees it and restores.

import { type FacetSelf, obj, SessionId } from "@earendil-works/pi-roam/v1";
import { defineMentionType, rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { ArchiveIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceItem, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useEffectEvent, useState } from "react";
import { ArchivedNames, type ArchivedSession } from "./contract.ts";
import { messages } from "./messages.ts";
import { searchArchivedPlugin } from "./plugin.ts";
import { RestoreView } from "./restore-hold.ts";

type Subject = { session: SessionId };

/** Only ever found to open: a session's agent can't read an archived one, so `@` never offers it. */
const ArchivedMention = defineMentionType<Subject>(
	searchArchivedPlugin.id("archived-session"),
	obj({ session: SessionId }),
);

/** The lowest score listed: a substring. Letters merely in order would match most of a long archive. */
const MATCH_MIN = 50;
const ITEMS_MAX = 20;

export function archivedNames(self: FacetSelf): void {
	mentionType(self, ArchivedMention, {
		title: messages.message("archivedSessions"),
		icon: ArchiveIcon,
		source: ArchivedSource,
		open: ({ session }) => ({
			kind: "target",
			target: { kind: "workspace", workspace: session },
			to: { kind: "view", view: RestoreView },
		}),
	});
}

function ArchivedSource({ query, purpose, base, report }: SourceProps<Subject>) {
	const asked = purpose === "open" && base;
	const hold = useHeld(ArchivedNames, asked ? {} : undefined, []);
	const list = hold.kind === "ready" ? hold.held.plain.list : undefined;
	const { t } = useMessages(messages);
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	const [names, setNames] = useState<readonly ArchivedSession[]>();
	const [failure, setFailure] = useState<string>();
	// Once per opening of the menu: the source stays while a query is typed.
	useEffect(() => {
		if (list === undefined) return;
		let gone = false;
		void run((ctx) => list({}, ctx)).then((result) => {
			if (gone) return;
			if (result.kind === "done") setNames(result.value);
			else setFailure(t("unavailable"));
		});
		return () => {
			gone = true;
		};
	}, [list, t]);
	const lost = hold.kind === "failed" || hold.kind === "unavailable";
	useEffect(() => {
		if (!asked || lost) report({ query, items: [], done: true });
		else if (failure !== undefined) report({ query, items: [], done: true, error: failure });
		else if (names === undefined) report({ query, items: [], done: false });
		else report({ query, items: matching(names, query, (place) => t("archivedIn", place)), done: true });
	}, [asked, lost, failure, names, query, report, t]);
	return null;
}

/** The best of `names` (newest first) for `query`, each just below a live session matching as well. */
function matching(
	names: readonly ArchivedSession[],
	query: string,
	hint: (place: string) => string,
): readonly SourceItem<Subject>[] {
	return (
		names
			.map(({ session, name, place }) => ({
				key: session,
				subject: { session },
				label: name,
				hint: hint(place),
				score: rankLabel(query, name) - 1,
			}))
			.filter(({ label, score }) => label !== "" && score >= MATCH_MIN - 1)
			.sort((a, b) => b.score - a.score)
			.slice(0, ITEMS_MAX)
			// The menu orders equal scores by label: nudged apart, they stay newest first.
			.map((item, at) => ({ ...item, score: item.score - at / 1_000 }))
	);
}
