// Jump to session by number… (Ctrl+E): a command menu page listing the numbered sessions. Typing a number goes there as
// soon as no longer number could be meant, as the tmux switcher it is modelled on; Enter takes the first one shown.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Command, useHeld, useLinks } from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { SessionNumbers } from "./contract.ts";
import { messages } from "./messages.ts";
import { railStore } from "./model.ts";
import { jumpOf } from "./numbering.ts";
import { railPlugin } from "./plugin.ts";

export const JumpToSession: Command = {
	id: railPlugin.id("jump"),
	title: messages.message("jump"),
	keys: ["ctrl+e"],
};

const NO_PARAMS = {} as const;
const READ = ["numbers"] as const;

export function JumpPage() {
	const query = useCommandMenuQuery();
	const links = useLinks();
	const { sessions, projects } = useSyncExternalStore(railStore.subscribe, railStore.read);
	const held = useHeld(SessionNumbers, NO_PARAMS, READ);
	const numbers = held.kind === "ready" ? held.held.data.numbers : undefined;
	const entries = useMemo(() => {
		const byId = new Map<string, number>(numbers?.map(({ session, number }) => [session, number]));
		return sessions.flatMap(({ row, name, parent }) => {
			const number = byId.get(row);
			return number === undefined ? [] : [{ row, name, number, place: projects.get(parent)?.name ?? "" }];
		});
	}, [sessions, projects, numbers]);
	const { shown, go } = jumpOf(entries, query);
	const list = useRef<HTMLDivElement>(null);
	const target = go?.row;
	useEffect(() => {
		// A page has no call to pick a choice itself; a press on the one left closes the menu and runs it as Enter would.
		if (target !== undefined) list.current?.querySelector<HTMLElement>('[role="option"]')?.click();
	}, [target]);
	const open = (workspace: WorkspaceId) => () => links.open({ kind: "workspace", workspace });
	return (
		<div ref={list}>
			<CommandGroup title={messages.message("sessions")}>
				{shown.map(({ row, name, number, place }) => (
					<CommandItem hint={place} key={row} onPick={open(row)} title={`${number}  ${name}`} />
				))}
			</CommandGroup>
		</div>
	);
}
