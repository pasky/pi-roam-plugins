// The one way an archived session is restored from a search. A pick goes to the session's address with
// `?view=<RestoreView>`, a plain link, so every way of opening one works alike. This hold sees it, says what happens,
// restores, and goes on in place: Back never lands there and restores again. Leaving the address before the restore
// is done unmounts it: the restore may still go through, but the person stays where they went.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ArchivedPlace, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Links,
	redirect,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { TranscriptEntryLink, type TranscriptEntryLinkProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef } from "react";
import { messages } from "./messages.ts";
import { searchArchivedPlugin } from "./plugin.ts";
import "./restore.css";

/** No view is registered by this id: only our own links carry it. */
export const RestoreView = searchArchivedPlugin.view("restore");

type Entry = Pick<TranscriptEntryLinkProps, "conversation" | "entry">;

/** The address restoring `session` and opening it, at `entry` where one is given. */
export function restoreHref(links: Links, session: SessionId, entry: Entry): string {
	const piece = [JSON.stringify([entry.conversation, entry.entry])];
	return links.href({ kind: "workspace", workspace: session }, { kind: "view", view: RestoreView, piece });
}

/** The entry a piece names; none for a session's own start or a piece nobody made. */
function entryOf(piece: readonly string[]): Entry | undefined {
	try {
		const [conversation, entry] = JSON.parse(piece[0] ?? "null");
		// The entry link only builds an address of them; the page there says if they name nothing.
		return { conversation, entry };
	} catch {
		return undefined;
	}
}

export function RestoreHold() {
	const route = useRoute();
	const links = useLinks();
	if ((route.kind !== "at" && route.kind !== "target") || route.target.kind !== "workspace") return null;
	if (route.face.kind !== "view" || route.face.view !== RestoreView) return null;
	const { workspace } = route.target;
	const entry = entryOf(route.piece);
	if (entry === undefined)
		return <Restore href={links.href({ kind: "workspace", workspace })} key={workspace} workspace={workspace} />;
	return (
		<TranscriptEntryLink {...entry} session={workspace as SessionId}>
			{(href) => <Restore href={href} key={workspace} workspace={workspace} />}
		</TranscriptEntryLink>
	);
}

const PLACE_READ = ["parent", "name"] as const;
const NO_READ = [] as const;

function Restore({ workspace, href }: { readonly workspace: WorkspaceId; readonly href: string }) {
	const { t } = useMessages(messages);
	const place = useHeld(ArchivedPlace, { workspace }, PLACE_READ);
	const name = place.kind === "ready" ? place.held.data.name : "";
	const parent = useWorkspace(place.kind === "ready" ? place.held.data.parent : undefined, NO_READ);
	const held = parent.kind === "ready" ? parent.held : undefined;
	const move = held?.can.move;
	const action = useAction(held);
	const here = useRef(false);
	useEffect(() => {
		here.current = true;
		return () => {
			here.current = false;
		};
	}, []);
	const open = useEffectEvent(() => {
		if (here.current) redirect(href);
	});
	const restore = () => {
		if (move === undefined) return;
		void action.run((ctx) => move.archiveWorkspace({ workspace, archived: false }, ctx));
	};
	const start = useEffectEvent(restore);
	const ready = move !== undefined;
	useEffect(() => {
		if (ready) start();
	}, [ready]);
	// Nothing archived there (any more): restored by us or by someone else, or never this person's to see. The
	// session's own page shows it or says why not.
	const gone = place.kind === "unavailable" || (place.kind === "ready" && place.held.data.parent === "");
	useEffect(() => {
		if (gone) open();
	}, [gone]);

	const refused = parent.kind === "unavailable" || (parent.kind === "ready" && !ready);
	const error =
		action.error ??
		(place.kind === "failed" ? place.error : parent.kind === "failed" ? parent.error : undefined) ??
		(refused ? t("mayNotRestore") : undefined);
	return (
		<div className="pasky-search-archived-restore" data-search-archived-restore="">
			<Stack align="center" gap="medium">
				<Text role="status">{error === undefined ? t("restoring", name) : t("notRestored", name)}</Text>
				{error === undefined ? null : (
					<>
						<ErrorLine text={error} />
						<Stack direction="row" gap="small">
							<Button hierarchy="secondary" onClick={() => history.back()}>
								{t("back")}
							</Button>
							{ready ? <Button onClick={restore}>{t("retry")}</Button> : null}
						</Stack>
					</>
				)}
			</Stack>
		</div>
	);
}
