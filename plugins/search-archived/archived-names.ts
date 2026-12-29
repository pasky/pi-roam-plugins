// The best few archived sessions among the names Cmd+K and the sidebar's search button find; `ArchivedPage` lists all.

import { type FacetSelf, obj, PI_WORKSPACE, RolePlaces, SessionId } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ArchiveIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceItem, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { matching, useArchivedNames } from "./names.ts";
import { searchArchivedPlugin } from "./plugin.ts";
import { RestoreView } from "./restore-hold.tsx";

type Subject = { session: SessionId };

/** Only ever found to open: a session's agent can't read an archived one, so `@` never offers it. */
const ArchivedMention = defineMentionType<Subject>(
	searchArchivedPlugin.id("archived-session"),
	obj({ session: SessionId }),
);

/** Few, so that live results and the message search below stay in sight. */
const ITEMS_MAX = 5;

/**
 * Pi Roam's own source waits 150 ms and for this list before it names live sessions. Ours answers after it: otherwise a
 * quick Enter would restore an archived session where a live one is about to come first.
 */
const PAUSE_MS = 200;
const LIVE_SESSIONS = {
	under: PI_WORKSPACE,
	kind: SessionWorkspace.name,
	containers: false,
	makes: "",
	activity: true,
};
const LIST = ["list"] as const;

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
	const answer = useArchivedNames(asked);
	const live = useHeld(RolePlaces, asked ? LIVE_SESSIONS : undefined, LIST).kind;
	const { t, locale } = useMessages(messages);
	// One per edit: going back to an earlier query waits anew too.
	const edit = useMemo(() => ({ query }), [query]);
	const [settled, setSettled] = useState<typeof edit>();
	useEffect(() => {
		const timer = setTimeout(() => setSettled(edit), PAUSE_MS);
		return () => clearTimeout(timer);
	}, [edit]);
	const names = answer.kind === "ready" ? answer.names : undefined;
	const waits = asked && answer.kind !== "failed" && (names === undefined || live === "loading" || settled !== edit);
	useEffect(() => {
		if (!asked) return report({ query, items: [], done: true });
		if (waits) return report({ query, items: [], done: false });
		if (names === undefined) return report({ query, items: [], done: true, error: t("namesFailed") });
		const found = matching(names, query);
		const items = found
			.slice(0, ITEMS_MAX)
			.map(({ session, name, place, archivedAt, score }, at): SourceItem<Subject> => {
				const when = new Date(archivedAt).toLocaleDateString(locale, { day: "numeric", month: "short" });
				const more = found.length > ITEMS_MAX && at === 0 ? [t("someOf", ITEMS_MAX, found.length)] : [];
				return {
					key: session,
					subject: { session },
					label: t("restore", name),
					hint: [...more, when, place].filter((part) => part !== "").join(" · "),
					// Below a live session matching as well, and nudged apart: equal scores would be ordered by label.
					score: score - 1 - at / 1_000,
				};
			});
		report({ query, items, done: true });
	}, [asked, waits, names, query, report, t, locale]);
	return null;
}
