// Several sessions' status as one: a spinner if any works, else failed, else unread, else the latest activity's age.
// Kept identical in `plugins/rail` and `plugins/side-agents`, so neither plugin needs the other.

import type { EpochMs, SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { markOf, reasonOf, SessionMark, type SessionStatus, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";

/** What a rollup reads of a session's Selection row. */
export type RollupRow = Pick<SelectionRow<WorkspaceId>, "touchedAt" | "attention" | "summary" | "marks">;

/** The most pressing status among some sessions, why the failed one failed, and the latest activity of any. */
export type Rollup = {
	readonly status: SessionStatus;
	readonly reason: string | undefined;
	readonly touchedAt: EpochMs;
};

const PRESSING: readonly SessionStatus[] = ["working", "failed", "unread", "idle"];

/** `rows` as one status; `undefined` for no rows. */
export function rollupOf(rows: readonly RollupRow[]): Rollup | undefined {
	let best: Rollup | undefined;
	for (const row of rows) {
		const status = markOf(row);
		const touchedAt = best === undefined || row.touchedAt > best.touchedAt ? row.touchedAt : best.touchedAt;
		best =
			best === undefined || PRESSING.indexOf(status) < PRESSING.indexOf(best.status)
				? { status, reason: reasonOf(row), touchedAt }
				: { ...best, touchedAt };
	}
	return best;
}

/** A rollup's mark, drawn as a session row draws its own; nothing while idle. */
export function RollupMark({ rollup }: { readonly rollup: Rollup }) {
	if (rollup.status === "idle") return null;
	if (rollup.status === "working")
		return (
			<span data-session-mark="working" style={{ display: "inline-flex" }}>
				<WorkingMark working />
			</span>
		);
	return <SessionMark reason={rollup.reason} status={rollup.status} />;
}

/** A rollup's age: how long ago any of its sessions was last active. */
export function RollupAge({ rollup }: { readonly rollup: Rollup }) {
	return <TimeAgo at={rollup.touchedAt} />;
}
