// Restores the archived session an address names with `?view=<RestoreView>` and goes on to it in place, so Back never
// lands there and restores it again. No view is registered by that id: only our own links carry it.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArchivedPlace } from "@earendil-works/pi-roam/v1";
import { redirect, useAction, useHeld, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { createElement, useEffect, useEffectEvent } from "react";
import { searchArchivedPlugin } from "./plugin.ts";

export const RestoreView = searchArchivedPlugin.view("restore");

export function RestoreHold() {
	const route = useRoute();
	if ((route.kind !== "at" && route.kind !== "target") || route.target.kind !== "workspace") return null;
	if (route.face.kind !== "view" || route.face.view !== RestoreView) return null;
	const { workspace } = route.target;
	return createElement(Restore, { key: workspace, workspace });
}

const PLACE_READ = ["parent"] as const;
const NO_READ = [] as const;

function Restore({ workspace }: { readonly workspace: WorkspaceId }) {
	const links = useLinks();
	const place = useHeld(ArchivedPlace, { workspace }, PLACE_READ);
	const parent = useWorkspace(place.kind === "ready" ? place.held.data.parent : undefined, NO_READ);
	const held = parent.kind === "ready" ? parent.held : undefined;
	const move = held?.can.move;
	const action = useAction(held);
	const restore = useEffectEvent(async () => {
		const result = await action.run((ctx) => move!.archiveWorkspace({ workspace, archived: false }, ctx));
		if (result.kind === "done") open();
	});
	const open = useEffectEvent(() => redirect(links.href({ kind: "workspace", workspace })));
	const ready = move !== undefined;
	useEffect(() => {
		if (ready) void restore();
	}, [ready]);
	// Not archived any more, or not to be seen: the session's own page says which.
	const lost = place.kind === "unavailable";
	useEffect(() => {
		if (lost) open();
	}, [lost]);
	return null;
}
