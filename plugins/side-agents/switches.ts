// Per-thing switches value for `pasky.side-agents.tools`.

import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { SIDE_AGENT_SWITCHES, SideAgentToolsKind } from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";

const KNOWN_SWITCHES = new Set<string>([...SIDE_AGENT_SWITCHES, MANAGE]);

/** Migrate older disabled-switch lists to v3 (dropping removed switches like `wait_any`, preserving `manage`). */
export function migrateSwitches(old: unknown): string[] {
	return Array.isArray(old)
		? old.filter((name): name is string => typeof name === "string" && KNOWN_SWITCHES.has(name))
		: [];
}

/** Each Side agents tools thing's switches off: every switch on until flipped off. */
export const Switches = sideAgentsPlugin.thingValue(SideAgentToolsKind, "switches", {
	...switchesValue(SIDE_AGENT_SWITCHES),
	// Version 3 dropped `wait_any` and added `send`, `status`, `stop`: keep only still-known disabled switches (including `manage`).
	version: 3,
	migrate: migrateSwitches,
});
