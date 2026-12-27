// Texts people read in Settings → Transcript, the command palette, and the scrollbar edge tick tooltip.

import { quietWorkPlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	enabledTitle: "Quiet work",
	enabledHint:
		"Indent thoughts under a subtle vertical rule and frame inline tool call previews into quieter cards so assistant answers stand out.",
	recessTitle: "Gently recess work rows",
	recessHint:
		"Soften thought and tool rows slightly until hovered. Intermediate and final assistant responses always stay at full contrast.",
	edgeTickTitle: "Last response edge tick",
	edgeTickHint: "Show a clickable mint tick on the transcript scrollbar edge marking the latest final model response.",
	on: "On",
	off: "Off",
	toggleCommand: "Toggle quiet work",
	jumpCommand: "Jump to start of last response",
	edgeTickLabel: "Jump to start of last response",
} as const;

export const messages = quietWorkPlugin.messages({ en });
