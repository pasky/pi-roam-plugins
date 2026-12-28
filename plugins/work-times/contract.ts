// Preferences for `pasky.work-times`.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { workTimesPlugin } from "./plugin.ts";

export type ToggleMode = "off" | "on";

/** Whether tool calls show how long they took, or have been running. */
export const CallDurations = workTimesPlugin.preference<ToggleMode>("call-durations", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether the margin left of the transcript shows when each row happened. */
export const MarginTimestamps = workTimesPlugin.preference<ToggleMode>("margin-timestamps", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});
