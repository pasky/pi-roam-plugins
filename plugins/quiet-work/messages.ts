// Texts people read in Settings → Transcript, the command palette, and the scrollbar edge tick tooltips.

import { quietWorkPlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	enabledTitle: "Quiet work",
	enabledHint:
		"Indent thoughts under a subtle vertical rule and frame inline tool call previews into flat recessed cards so assistant answers stand out.",
	recessTitle: "Gently recess work rows",
	recessHint:
		"Soften thought and tool rows slightly until hovered. Intermediate and final assistant responses always stay at full contrast.",
	edgeTickTitle: "Scrollbar response ticks",
	edgeTickHint:
		"Show clickable ticks on the transcript scrollbar edge for final responses (mint), intermediate responses (blue), and user messages.",
	on: "On",
	off: "Off",
	toggleCommand: "Toggle quiet work",
	jumpCommand: "Jump to start of last response",
	tickFinalLabel: "Jump to response",
	tickNoteLabel: "Jump to intermediate response",
	tickUserLabel: "Jump to user message",
} as const;

export const messages = quietWorkPlugin.messages({ en });
