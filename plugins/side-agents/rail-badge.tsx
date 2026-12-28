// What a side agent's sidebar row shows before its name: its worktree number, its agent id, and, where side agents are
// nested below it, the fold: the number is the button (a chevron while hovered, as a project's folder icon; always one on
// a session with no worktree of its own). Folded, the hidden sessions' combined state stands beside it; the row's own
// state stays at its end.

import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { KeyboardArrowDownIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { RollupAge, RollupMark, rollupOf } from "./session-rollup.tsx";

export function RailBadge({
	slot,
	agentId,
	name,
	folded,
	hidden,
	onToggle,
}: {
	readonly slot: number | undefined;
	readonly agentId: string | undefined;
	readonly name: string;
	readonly folded: boolean;
	/** The sessions nested below, hidden while folded. */
	readonly hidden: readonly SelectionRow<WorkspaceId>[];
	/** Left out: nothing is nested below. */
	readonly onToggle: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const number = slot === undefined ? null : <span className="pasky-side-agent-slot">⎇{slot}</span>;
	const rollup = folded && onToggle !== undefined ? rollupOf(hidden) : undefined;
	return (
		<>
			{onToggle === undefined ? (
				number
			) : (
				<button
					aria-expanded={!folded}
					aria-label={folded ? t("railUnfold", name) : t("railFold", name)}
					className="pasky-side-agent-fold"
					onClick={onToggle}
					type="button"
				>
					{number}
					<span aria-hidden className="pasky-side-agent-chevron">
						<KeyboardArrowDownIcon />
					</span>
				</button>
			)}
			{rollup === undefined ? null : (
				<span className="pasky-side-agent-rollup">
					{rollup.status === "idle" ? <RollupAge rollup={rollup} /> : <RollupMark rollup={rollup} />}
				</span>
			)}
			{/* A new side agent is named by its id until its first summary: said once. */}
			{agentId === undefined || agentId === name ? null : (
				<span className="pasky-side-agent-id" title={agentId}>
					{agentId}
				</span>
			)}
		</>
	);
}
