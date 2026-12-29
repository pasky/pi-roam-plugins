// Texts people read in Settings → Transcript.

import { workTimesPlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	durationsTitle: "Tool call durations",
	durationsHint:
		"Show how long each step takes, and the total of a finished group of steps with what it was spent on.",
	timestampsTitle: "Timestamps in the margin",
	timestampsHint:
		"Show when each message, thought, tool call and answer happened, dimly to the left of the transcript.",
	total: "Total",
	partModel: "Thinking and writing",
	partTools: "Tool calls",
	partOther: "Other",
	on: "On",
	off: "Off",
} as const;

export const messages = workTimesPlugin.messages({ en });
