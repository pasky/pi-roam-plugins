// Headless session watcher: auto-opens unseen HTML widgets, canvas boards, and markdown documents beside the chat
// on desktop viewports when viewing or switching back to a session.

import { plugin, slotOf, useHost, useManagedThings, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type SideCommandsProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useSyncExternalStore } from "react";
import { mergeSeenIds, parseSeenIds, selectThingsToOpen } from "./select.ts";

const autoOpenWeb = plugin("pasky.auto-open-things");

/** Hidden side-part token used solely to mount `AutoOpenWatcher` inside every session's side area. */
export const WatcherPart = autoOpenWeb.sidePart<undefined>("watcher");

/** Thing IDs already auto-opened in each session on this device, so manually closing a tab never reopens it. */
export const AutoOpened = autoOpenWeb.pageSlot<readonly string[]>("opened", {
	initial: [],
	stored: { version: 1, parse: parseSeenIds },
});

/** Only things living directly in the session (never inherited from above). */
const HERE = { from: "here" } as const;

/** Watches the session's own things and auto-opens any newly seen widget, board, or document beside the transcript. */
export function AutoOpenWatcher({ session }: SideCommandsProps<undefined>) {
	const side = useSessionSide();
	const narrow = useNarrowViewport();
	const managed = useManagedThings(session, HERE);
	const handle = slotOf(useHost(), AutoOpened, session);
	const slotReady = useSyncExternalStore(handle.subscribe, handle.ready, handle.ready);

	useEffect(() => {
		if (narrow || !slotReady || side === undefined || managed.kind !== "ready") return;
		const seen = handle.read();
		const toOpen = selectThingsToOpen(managed.rows, seen);
		if (toOpen.length === 0) return;
		handle.set(mergeSeenIds(seen, toOpen));
		for (const thing of toOpen) side.open(thing, { focus: false });
	}, [narrow, slotReady, side, managed, handle]);

	return null;
}

/** Never rendered (`opens: "open"` and nothing opens `WatcherPart`). */
export function EmptyPane() {
	return null;
}

/** Never rendered (`opens: "open"` keeps the entry out of the "+" menu). */
export function EmptyIcon() {
	return null;
}
