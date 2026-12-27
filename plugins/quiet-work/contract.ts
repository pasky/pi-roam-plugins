// Preferences for `pasky.quiet-work`: framed calls + indented thoughts, gentle work recess, and scrollbar edge tick.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { quietWorkPlugin } from "./plugin.ts";

/** On/off toggle shared across boolean-style preferences. */
export type ToggleMode = "off" | "on";

/** Whether thoughts are indented with a subtle rule and inline tool previews are framed into quiet cards. */
export const QuietWorkEnabled = quietWorkPlugin.preference<ToggleMode>("enabled", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether thought and tool rows are gently recessed until hovered (never applied to assistant answers). */
export const QuietWorkRecess = quietWorkPlugin.preference<ToggleMode>("recess", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether a clickable mint tick marks the latest final response on the transcript scrollbar edge. */
export const QuietWorkEdgeTick = quietWorkPlugin.preference<ToggleMode>("edge-tick", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});
