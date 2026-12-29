// What a side agent's sidebar row shows before its name: its worktree number, its agent id, and, where side agents are
// nested below it, the fold: the number is the button (a chevron while hovered, as a project's folder icon; always one on
// a session with no worktree of its own). Folded, the hidden sessions' combined state stands beside it; the row's own
// state stays at its end.

import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { KeyboardArrowDownIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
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
			{agentId === undefined || agentId === name ? null : <AgentId agentId={agentId} name={name} />}
		</>
	);
}

/**
 * A side agent's id, trimmed to leave its summary room. While it is, the hovered row's tooltip is the whole id and
 * `name`: on the row's link, as its click area covers the id. The rail sets that link's tooltip for a clipped name as the
 * pointer enters, from React's `mouseover`; the native `mouseenter` comes after it.
 */
function AgentId({ agentId, name }: { readonly agentId: string; readonly name: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const shown = ref.current;
		const link = shown
			?.closest("[data-pasky-side-agent-host]")
			?.parentElement?.querySelector<HTMLElement>(":scope > [data-coding-row]");
		if (!shown || !link) return;
		const enter = () => {
			if (shown.scrollWidth > shown.clientWidth) link.title = name === "" ? agentId : `${agentId}\n${name}`;
		};
		link.addEventListener("mouseenter", enter);
		return () => link.removeEventListener("mouseenter", enter);
	}, [agentId, name]);
	return (
		<span className="pasky-side-agent-id" ref={ref}>
			{agentId}
		</span>
	);
}
