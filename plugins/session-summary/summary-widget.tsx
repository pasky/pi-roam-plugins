// Session-scoped Cmd+K commands (Update session summary, Reset session summary, Session summary status…) and a dimmed
// Pi-CLI-style summary line placed on the left side above the chat box (in the dock row opposite Share / Add people).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	AutoAwesomeIcon,
	type Command,
	createPortal,
	ErrorLine,
	InfoIcon,
	RefreshIcon,
	RestartAltIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem } from "@earendil-works/pi-roam/v1/web/commands";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef, useState } from "react";
import { EMPTY_SUMMARY_STATUS, SessionSummaryControl, SessionSummaryState, ShowSummaryWidget } from "./contract.ts";
import { messages } from "./messages.ts";
import { sessionSummaryPlugin } from "./plugin.ts";
import { formatUsd } from "./summarize.ts";
import "./summary-widget.css";

/** Force an immediate summary update for the current session, bypassing debounce. */
export const UpdateSummaryCommand: Command = {
	id: sessionSummaryPlugin.id("update"),
	title: messages.message("updateCommand"),
	icon: RefreshIcon,
};

/** Clear accumulated summary state and reset the session name back to its first message. */
export const ResetSummaryCommand: Command = {
	id: sessionSummaryPlugin.id("reset"),
	title: messages.message("resetCommand"),
	icon: RestartAltIcon,
};

/** Open a Cmd+K status page showing the active model, token usage, cost breakdown, and quick actions. */
export const SummaryStatusCommand: Command = {
	id: sessionSummaryPlugin.id("status"),
	title: messages.message("statusCommand"),
	icon: AutoAwesomeIcon,
};

const READ_STATE = ["status"] as const;
const READ_CONTROL = ["pending", "resolvedModel", "lastError"] as const;

/** Mounted in the composer's `below` slot; no-ops outside an active session. */
export function SummaryComposerPart({ where }: ComposerButtonProps) {
	if (where.session === undefined) return null;
	return <SessionSummaryBridge session={where.session} />;
}

/**
 * Finds the Coding app's dock row (`dockLine`, right above `[data-composer]` inside `[data-main-foot]`) and creates a
 * dedicated mount element inside it so the summary sits on the left side opposite Share / Add people.
 * Skips subagent panes (which have no built-in `.dockLine` and shouldn't repeat the main session's summary).
 */
function useDockSummarySlot(anchorRef: React.RefObject<HTMLSpanElement | null>): {
	readonly slot: HTMLDivElement | null;
	readonly suppressFallback: boolean;
} {
	const [state, setState] = useState<{
		readonly slot: HTMLDivElement | null;
		readonly suppressFallback: boolean;
	}>({ slot: null, suppressFallback: false });

	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		if (anchor === null) return;
		if (anchor.closest("[data-subagents-pane]") !== null) {
			setState({ slot: null, suppressFallback: true });
			return;
		}
		const dock = anchor.closest("[data-main-foot]");
		if (dock === null) return;

		let mount: HTMLDivElement | null = null;

		const findBuiltInDockLine = (): Element | null => {
			for (const child of dock.children) {
				if (child.hasAttribute("data-composer")) return null;
				if (!child.hasAttribute("data-pasky-dock-line")) return child;
			}
			return null;
		};

		const attach = (): boolean => {
			if (mount?.isConnected) return true;
			const first = findBuiltInDockLine();
			if (first === null) return false;
			const created = document.createElement("div");
			created.setAttribute("data-pasky-summary-slot", "");
			// Insert right after `.dockStart` (SubagentsBar wrapper) so SubagentsBar stays far-left when present and
			// the summary takes the remaining left space opposite dock meta / Elevated / Share.
			const after = first.firstElementChild;
			if (
				after !== null &&
				!after.hasAttribute("data-coding-here") &&
				!after.hasAttribute("data-coding-elevated") &&
				!after.hasAttribute("data-pasky-dock-meta")
			) {
				after.insertAdjacentElement("afterend", created);
			} else {
				first.prepend(created);
			}
			mount = created;
			setState({ slot: created, suppressFallback: false });
			return true;
		};

		let observer: MutationObserver | undefined;
		if (!attach()) {
			observer = new MutationObserver(() => {
				if (attach()) observer?.disconnect();
			});
			observer.observe(dock, { childList: true });
		}

		return () => {
			observer?.disconnect();
			mount?.remove();
			mount = null;
			setState({ slot: null, suppressFallback: false });
		};
	}, [anchorRef]);

	return state;
}

function SessionSummaryBridge({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const [showWidget] = usePreference(ShowSummaryWidget);
	const stateHold = useHeld(SessionSummaryState, { session }, READ_STATE);
	const controlHold = useHeld(SessionSummaryControl, { session }, READ_CONTROL);
	const control = controlHold.kind === "ready" ? controlHold.held : undefined;
	const action = useAction(control);
	const canSend = control?.can.send;

	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const { slot: dockSlot, suppressFallback } = useDockSummarySlot(anchorRef);

	const runUpdate =
		canSend === undefined ? undefined : () => action.run((ctx) => canSend.update({ force: true }, ctx));
	const runReset = canSend === undefined ? undefined : () => action.run((ctx) => canSend.reset({}, ctx));

	useCommand(UpdateSummaryCommand, runUpdate);
	useCommand(ResetSummaryCommand, runReset);
	useCommand(SummaryStatusCommand, () => ({ page: <SummaryStatusPage session={session} /> }));

	const status = stateHold.kind === "ready" ? stateHold.held.data.status : EMPTY_SUMMARY_STATUS;
	const pending = control?.data.pending ?? false;
	const model = control?.data.resolvedModel || status.model;
	const err = control?.data.lastError || status.lastError;

	const badge = pending
		? t("widgetUpdating")
		: status.pausedByManualRename
			? `[${t("widgetPaused")}]`
			: status.turnsSinceSummary > 0 && status.summary !== ""
				? `[${t(status.turnsSinceSummary === 1 ? "widgetTurnsAgo" : "widgetTurnsAgoPlural", status.turnsSinceSummary)}]`
				: undefined;

	const body =
		status.summary !== ""
			? status.summary
			: status.turnsSinceSummary > 0
				? status.turnsSinceSummary === 1
					? t("widgetNewTurn")
					: t("widgetNewTurns", status.turnsSinceSummary)
				: "";

	const visible = showWidget === "on" && (badge !== undefined || body !== "" || err !== "");
	const tooltipParts = [
		status.summary !== "" ? status.summary : undefined,
		model !== "" ? `${t("modelLabel")}: ${model}` : undefined,
		t("widgetTooltip"),
	].filter(Boolean);

	const bar = visible ? (
		<button
			className="pasky-summary-bar"
			data-pasky-summary-bar=""
			disabled={pending || runUpdate === undefined}
			onClick={() => void runUpdate?.()}
			title={tooltipParts.join(" — ")}
			type="button"
		>
			{badge === undefined ? null : <span className="pasky-summary-badge">{badge}</span>}
			{body === "" ? null : <span className="pasky-summary-text">{body}</span>}
			{err === "" ? null : <span className="pasky-summary-error">[{t("widgetErrorPrefix", err)}]</span>}
		</button>
	) : null;

	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{dockSlot !== null ? (bar === null ? null : createPortal(bar, dockSlot)) : suppressFallback ? null : bar}
		</>
	);
}

const NOOP = () => {};

function SummaryStatusPage({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const stateHold = useHeld(SessionSummaryState, { session }, READ_STATE);
	const controlHold = useHeld(SessionSummaryControl, { session }, READ_CONTROL);
	const control = controlHold.kind === "ready" ? controlHold.held : undefined;
	const action = useAction(control);
	const canSend = control?.can.send;

	const status = stateHold.kind === "ready" ? stateHold.held.data.status : EMPTY_SUMMARY_STATUS;
	const pending = control?.data.pending ?? false;
	const activeModel = status.model || control?.data.resolvedModel || t("modelNone");
	const err = control?.data.lastError || status.lastError;
	const costLine = t(
		"costBreakdown",
		formatUsd(status.costTotal),
		formatUsd(status.costInput),
		formatUsd(status.costOutput),
		formatUsd(status.costCacheRead),
		formatUsd(status.costCacheWrite),
	);

	return (
		<>
			<CommandGroup title={messages.message("actionsHeading")}>
				{canSend === undefined ? (
					<ErrorLine text={t("notConnected")} />
				) : (
					<>
						<CommandItem
							disabled={pending}
							hint={pending ? t("updatingNow") : activeModel}
							icon={RefreshIcon}
							onPick={() => action.run((ctx) => canSend.update({ force: true }, ctx))}
							title={t("actionUpdateNow")}
						/>
						<CommandItem
							disabled={pending}
							icon={RestartAltIcon}
							onPick={() => action.run((ctx) => canSend.reset({}, ctx))}
							title={t("actionReset")}
						/>
					</>
				)}
			</CommandGroup>
			<CommandGroup title={messages.message("statusHeading")}>
				<CommandItem
					hint={status.summary || t("summaryEmpty")}
					icon={AutoAwesomeIcon}
					onContinue={NOOP}
					title={t("summaryLabel")}
				/>
				<CommandItem hint={activeModel} icon={InfoIcon} onContinue={NOOP} title={t("modelLabel")} />
				<CommandItem hint={String(status.llmCalls)} icon={InfoIcon} onContinue={NOOP} title={t("callsLabel")} />
				<CommandItem
					hint={t("tokensValue", status.inputTokens, status.outputTokens)}
					icon={InfoIcon}
					onContinue={NOOP}
					title={t("tokensLabel")}
				/>
				<CommandItem hint={costLine} icon={InfoIcon} onContinue={NOOP} title={t("costLabel")} />
				<CommandItem
					hint={String(status.turnsSinceSummary)}
					icon={InfoIcon}
					onContinue={NOOP}
					title={t("turnsLabel")}
				/>
				{status.pausedByManualRename ? (
					<CommandItem
						hint={t("manualPauseHint")}
						icon={InfoIcon}
						onContinue={NOOP}
						title={t("manualPauseLabel")}
					/>
				) : null}
				{err !== "" ? <ErrorLine text={`${t("errorLabel")}: ${err}`} /> : null}
			</CommandGroup>
		</>
	);
}
