// Commands declared by pasky.side-agents.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, type Command, command, LayersIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { sideAgentsPlugin } from "./plugin.ts";

/** Toggle starting a new session in an isolated git worktree on the start screen (Cmd+S / Ctrl+S). */
export const ToggleSideAgent: Command = {
	id: sideAgentsPlugin.id("toggle-start"),
	title: messages.message("toggleCommand"),
	icon: CallSplitIcon,
	keys: ["mod+s"],
};

/** Inspect tracked side agents, jump to their sessions, and reclaim orphan `.pi/active.lock` slots. */
export const ManageSideAgents: Command = {
	id: sideAgentsPlugin.id("manage"),
	title: messages.message("manageCommand"),
	icon: LayersIcon,
};

/** Register all web commands for pasky.side-agents. */
export function sideAgentCommands(self: FacetSelf): void {
	command(self, ToggleSideAgent);
	command(self, ManageSideAgents);
}
