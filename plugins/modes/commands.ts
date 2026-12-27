// Commands declared by pasky.modes.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { BoltIcon, type Command, command, LayersIcon, SettingsIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { modesPlugin } from "./plugin.ts";

/** Cycle to the next mode marked for Ctrl+Space cycling in the focused composer. */
export const CycleMode: Command = {
	id: modesPlugin.id("cycle"),
	title: messages.message("cycleCommand"),
	icon: BoltIcon,
	keys: ["ctrl+space"],
};

/** Open a Cmd+K subpage listing all configured modes for the focused composer. */
export const SelectMode: Command = {
	id: modesPlugin.id("select"),
	title: messages.message("selectCommand"),
	icon: LayersIcon,
};

/** Open the active Modes configuration Thing's Settings face. */
export const ConfigureModes: Command = {
	id: modesPlugin.id("configure"),
	title: messages.message("configureCommand"),
	icon: SettingsIcon,
};

/** Declares all mode commands from the plugin's web facet. */
export function modesCommands(self: FacetSelf): void {
	command(self, CycleMode);
	command(self, SelectMode);
	command(self, ConfigureModes);
}
