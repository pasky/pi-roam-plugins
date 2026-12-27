// User-facing strings for pasky.archived-subagents.

import { archivedSubagentsPlugin } from "./plugin.ts";

const en = {
	openSubagent: "Open subagent…",
	listTitle: "Subagents",
	archivedTitle: "Archived subagents",
	triggerLabel: (count: number) => `Archived subagents (${count})`,
	working: "Working",
	archived: "Archived",
	restoreOne: (name: string) => `Restore ${name}`,
} as const;

export const messages = archivedSubagentsPlugin.messages({ en });
