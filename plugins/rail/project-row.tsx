// A project row's end in the rail: its sessions' combined mark, or how long ago any was active. The stylesheet hides it
// while the project is open, where the sessions say it themselves.

import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useSyncExternalStore } from "react";
import { railStore } from "./model.ts";
import { RollupAge, RollupMark } from "./session-rollup.tsx";

function useRollup(row: RailRow) {
	return useSyncExternalStore(railStore.subscribe, () => railStore.read().projects.get(row.workspace)?.rollup);
}

/** The combined mark (nothing while every session is idle). */
export function ProjectMark({ row }: { readonly row: RailRow }) {
	const rollup = useRollup(row);
	if (rollup === undefined || rollup.status === "idle") return null;
	return (
		<span data-pasky-rail-project="">
			<RollupMark rollup={rollup} />
		</span>
	);
}

/** The latest activity's age. */
export function ProjectAge({ row }: { readonly row: RailRow }) {
	const rollup = useRollup(row);
	if (rollup === undefined) return null;
	return (
		<span data-pasky-rail-project="">
			<RollupAge rollup={rollup} />
		</span>
	);
}
