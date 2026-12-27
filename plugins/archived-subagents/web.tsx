// Web facet for pasky.archived-subagents:
// - Adds a quiet footer icon at the right edge of the main composer (beside cost/context)
//   that appears ONLY when a session has archived subagents and zero unarchived subagents
//   (when built-in SubagentsBar hides). Clicking it opens an archived-subagents picker
//   popover with click-to-open and Restore.
// - Replaces `ConversationCommands` so Cmd+K -> "Open subagent…" includes archived
//   subagents too (and stays enabled even when all subagents are archived).

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	Components,
	componentOf,
	ErrorLine,
	ForumIcon,
	Popover,
	SmartToyIcon,
	UnarchiveIcon,
	useAction,
	useCommand,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { TimeAgo, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { ConversationCommands, type ConversationCommandsProps } from "@earendil-works/pi-roam/v1/web/subagents";
import {
	type ComposerButtonProps,
	composerPart,
	type OpenConversation,
	useOpenConversation,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useMemo, useRef } from "react";
import { messages } from "./messages.ts";
import { archivedSubagentsPlugin } from "./plugin.ts";
import "./archived-subagents.css";

const READ_FOOTER = ["subagents", "archivedSubagents", "main"] as const;
const READ_COMMANDS = ["subagents", "archivedSubagents"] as const;

/** Matches built-in `pi.subagents`'s `OpenSubagent` command id so Cmd+K has one command. */
const OpenSubagentCommand: Command = {
	id: "pi.subagents.switch",
	title: messages.message("openSubagent"),
	icon: ForumIcon,
};

function sortByActivity(rows: readonly SubagentRow[]): SubagentRow[] {
	return [...rows].sort((a, b) => b.lastActivityAt - a.lastActivityAt);
}

/** Matches built-in `pi.subagents` active ordering: busy subagents first, then newest activity first. */
function sortActive(rows: readonly SubagentRow[]): SubagentRow[] {
	return [...rows].sort((a, b) => {
		const busyDiff = Number(b.run.kind === "busy") - Number(a.run.kind === "busy");
		return busyDiff !== 0 ? busyDiff : b.lastActivityAt - a.lastActivityAt;
	});
}

/** Quiet footer icon + popover shown on the right side of the main composer only when all subagents are archived. */
function ArchivedSubagentsFooter({ where }: ComposerButtonProps) {
	const open = useOpenConversation();
	if (where.session === undefined || open === undefined) return null;
	return <ArchivedSubagentsTrigger conversation={where.conversation} open={open} session={where.session} />;
}

function ArchivedSubagentsTrigger({
	session,
	conversation,
	open,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly open: OpenConversation;
}) {
	const hold = useSessionAgent(session, READ_FOOTER);
	const rows = useMemo(
		() => (hold.kind === "ready" ? sortByActivity(hold.held.data.archivedSubagents.rows) : []),
		[hold],
	);

	if (hold.kind !== "ready") return null;
	const { subagents, main } = hold.held.data;
	// Only show in the main conversation, and only when every subagent is archived (built-in bar is hidden).
	if (conversation !== undefined && main !== undefined && conversation !== main) return null;
	if (subagents.rows.length > 0 || rows.length === 0) return null;

	// Mount popup/action state inside a child so restoring a subagent unmounts and resets open state cleanly.
	return <ArchivedSubagentsPopover archiver={hold.held.can.archive} open={open} rows={rows} />;
}

function ArchivedSubagentsPopover({
	rows,
	archiver,
	open,
}: {
	readonly rows: readonly SubagentRow[];
	readonly archiver:
		| {
				readonly archiveAgent: (
					args: { readonly conversation: ConversationKey; readonly archived: boolean },
					ctx: Parameters<Parameters<ReturnType<typeof useAction>["run"]>[0]>[0],
				) => Promise<unknown>;
		  }
		| undefined;
	readonly open: OpenConversation;
}) {
	const popup = usePopup();
	const action = useAction();
	const { t } = useMessages(messages);
	const focusRef = useRef<HTMLDivElement>(null);
	const toTab = useRef(false);
	const { onOpenChange } = popup;

	const finalFocus = useCallback(() => {
		const tab = toTab.current;
		toTab.current = false;
		return !tab;
	}, []);

	const onOpen = useCallback(
		(target: ConversationKey) => {
			toTab.current = true;
			onOpenChange(false);
			open(target);
		},
		[onOpenChange, open],
	);

	const restore = (target: ConversationKey) => {
		if (archiver === undefined) return;
		void action.run((ctx) => archiver.archiveAgent({ conversation: target, archived: false }, ctx));
	};

	const label = t("triggerLabel", rows.length);

	return (
		<span data-pasky-archived-subagents="">
			<Popover.Root popup={popup}>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<Popover.Trigger
								aria-label={label}
								className="pasky-archived-subagents-trigger"
								data-pasky-archived-subagents-trigger=""
								type="button"
							>
								<SmartToyIcon />
								<span>{rows.length}</span>
							</Popover.Trigger>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
				<Popover.Portal>
					<Popover.Positioner align="end" side="top" sideOffset={8}>
						<Popover.Popup
							className="pasky-archived-subagents-tray"
							data-pasky-archived-subagents-list=""
							finalFocus={finalFocus}
							initialFocus={focusRef}
							ref={focusRef}
						>
							<Popover.Title className="pasky-archived-subagents-title">{t("archivedTitle")}</Popover.Title>
							{action.error === undefined ? null : <ErrorLine text={action.error} />}
							<ul className="pasky-archived-subagents-rows">
								{rows.map((row) => (
									<li className="pasky-archived-subagents-row" key={row.conversation}>
										<button
											className="pasky-archived-subagents-open"
											onClick={() => onOpen(row.conversation)}
											type="button"
										>
											<span className="pasky-archived-subagents-name">{row.name}</span>
											<TimeAgo at={row.lastActivityAt} className="pasky-archived-subagents-when" />
										</button>
										{archiver === undefined ? null : (
											<Tooltip.Root>
												<Tooltip.Trigger
													render={
														<IconButton
															aria-label={t("restoreOne", row.name)}
															disabled={action.pending}
															focusableWhenDisabled
															hierarchy="tertiary"
															onClick={() => restore(row.conversation)}
														>
															<UnarchiveIcon />
														</IconButton>
													}
												/>
												<Tooltip.Portal>
													<Tooltip.Positioner>
														<Tooltip.Popup>{t("restoreOne", row.name)}</Tooltip.Popup>
													</Tooltip.Positioner>
												</Tooltip.Portal>
											</Tooltip.Root>
										)}
									</li>
								))}
							</ul>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</span>
	);
}

/** Replaces built-in `ConversationCommands` so Cmd+K -> Open subagent… includes archived subagents too. */
function AllSubagentsCommands({ session }: ConversationCommandsProps) {
	const hold = useSessionAgent(session, READ_COMMANDS);
	const open = useOpenConversation();
	const any =
		hold.kind === "ready" &&
		(hold.held.data.subagents.rows.length > 0 || hold.held.data.archivedSubagents.rows.length > 0);
	useCommand(
		OpenSubagentCommand,
		open !== undefined && any ? () => ({ page: <SubagentCommandList open={open} session={session} /> }) : undefined,
	);
	return null;
}

function SubagentCommandList({ session, open }: { readonly session: SessionId; readonly open: OpenConversation }) {
	const { t } = useMessages(messages);
	const query = useCommandMenuQuery();
	const hold = useSessionAgent(session, READ_COMMANDS);
	if (hold.kind !== "ready") return null;

	const active = sortActive(hold.held.data.subagents.rows).map((row) => ({ row, archived: false as const }));
	const archived = sortByActivity(hold.held.data.archivedSubagents.rows).map((row) => ({
		row,
		archived: true as const,
	}));
	const archivedNameCounts = new Map<string, number>();
	for (const { row } of archived) {
		archivedNameCounts.set(row.name, (archivedNameCounts.get(row.name) ?? 0) + 1);
	}
	const listed = [...active, ...archived];
	const ranked =
		query === ""
			? listed
			: listed
					.map((entry) => ({ entry, score: rankLabel(query, entry.row.name) }))
					.filter(({ score }) => score > 0)
					.sort((a, b) => b.score - a.score)
					.map(({ entry }) => entry);

	return (
		<CommandGroup title={messages.message("listTitle")}>
			{ranked.map(({ row, archived: isArchived }) => {
				const hint = isArchived
					? (archivedNameCounts.get(row.name) ?? 0) > 1
						? `${t("archived")} · #${row.conversation}`
						: t("archived")
					: row.run.kind === "busy"
						? t("working")
						: undefined;
				return (
					<CommandItem hint={hint} key={row.conversation} onPick={() => open(row.conversation)} title={row.name} />
				);
			})}
		</CommandGroup>
	);
}

export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "footer",
		part: archivedSubagentsPlugin.id("footer"),
		component: ArchivedSubagentsFooter,
	});
	self.contribute(Components, [componentOf(ConversationCommands, AllSubagentsCommands, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
