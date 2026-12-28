// Commands declared by pasky.keyboard-flow.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	ChatBubbleIcon,
	type Command,
	command,
	TerminalIcon,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { keyboardFlowPlugin } from "./plugin.ts";

/** Smart single-terminal toggle: open/focus (spawning if none), or jump back to the chat prompt if already there. */
export const ToggleTerminal: Command = {
	id: keyboardFlowPlugin.id("toggle-terminal"),
	title: messages.message("toggleTerminal"),
	icon: TerminalIcon,
	keys: ["mod+e -"],
};

/** Focus the transcript pane and place the caret directly in the chat prompt. */
export const FocusPrompt: Command = {
	id: keyboardFlowPlugin.id("focus-prompt"),
	title: messages.message("focusPrompt"),
	icon: ChatBubbleIcon,
};

/** Scroll the transcript up to the start of the previous assistant response. */
export const PreviousResponse: Command = {
	id: keyboardFlowPlugin.id("previous-response"),
	title: messages.message("previousResponse"),
	icon: ArrowUpwardIcon,
	keys: ["mod+e p", "alt+pageUp"],
	repeats: true,
};

/** Scroll the transcript down to the start of the next assistant response, or back to the end. */
export const NextResponse: Command = {
	id: keyboardFlowPlugin.id("next-response"),
	title: messages.message("nextResponse"),
	icon: ArrowDownwardIcon,
	keys: ["mod+e n", "alt+pageDown"],
	repeats: true,
};

/** Declares the plugin's commands from its web facet. */
export function keyboardFlowCommands(self: FacetSelf): void {
	command(self, ToggleTerminal);
	command(self, FocusPrompt);
	command(self, PreviousResponse);
	command(self, NextResponse);
}
