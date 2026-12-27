// Per-thing switches value for `pasky.side-agents.tools`.

import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { SIDE_AGENT_SWITCHES, SideAgentToolsKind } from "./contract.ts";
import { sideAgentsPlugin } from "./plugin.ts";

/** Each Side agents tools thing's switches off: every switch on until flipped off. */
export const Switches = sideAgentsPlugin.thingValue(SideAgentToolsKind, "switches", switchesValue(SIDE_AGENT_SWITCHES));
