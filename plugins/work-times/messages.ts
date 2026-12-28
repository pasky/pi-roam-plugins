// Texts people read in Settings → Transcript.

import { workTimesPlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	durationsTitle: "Tool call durations",
	durationsHint:
		"Show how long each tool call took, counting while it runs, and count the working line from the start of the turn.",
	timestampsTitle: "Timestamps in the margin",
	timestampsHint:
		"Show when each message, thought, tool call and answer happened, dimly to the left of the transcript.",
	on: "On",
	off: "Off",
} as const;

export const messages = workTimesPlugin.messages({ en });
