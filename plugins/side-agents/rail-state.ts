// What the sidebar's side-agent rows read: every live session's state, and the subtrees the person folded.

import { arr, PI_WORKSPACE, type SelectionRow, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useAction, useHost, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { SideAgentSessions } from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";

/** One list for the page's life, whatever screen shows. */
const SCREEN = sideAgentsPlugin.id("rail");

/** The sessions whose nested side agents are folded away: kept per person on this device, as the rail's own folds. */
const Folded = plugin(sideAgentsPlugin.name).pageSlot<readonly string[]>("folded", {
	initial: [],
	stored: { version: 1, schema: arr(str()) },
});

/** The live sessions' rows, by id. */
export function useSessionRows(): ReadonlyMap<string, SelectionRow<WorkspaceId>> {
	const list = useSelection(SideAgentSessions, { workspace: PI_WORKSPACE, screen: SCREEN });
	const { overlap } = useAction();
	const rows = list.kind === "ready" ? list.rows : undefined;
	const more = list.kind === "ready" && list.moreAfter ? list.more : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `rows` asks for the page after each one that arrives.
	useEffect(() => {
		if (more !== undefined) void overlap(more);
	}, [more, rows?.length, overlap]);
	return useMemo(() => new Map(rows?.map((row) => [row.row, row])), [rows]);
}

/** The folded sessions, whether the stored ones are read yet, and their change. */
export function useFolded() {
	const handle = slotOf(useHost(), Folded);
	const ids = useSyncExternalStore(handle.subscribe, handle.read, handle.read);
	const ready = useSyncExternalStore(handle.subscribe, handle.ready, handle.ready);
	const folded = useMemo(() => new Set(ids), [ids]);
	return { folded, ready, setFolded: handle.set };
}
