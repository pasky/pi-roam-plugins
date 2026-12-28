// Web facet for pasky.side-agents:
// - Registers the `pasky.side-agents.tools` AgentTools settings page (`switchesPage`).
// - Adds the per-project "Side agent (worktree)" toggle pill (`Cmd+S` / `Ctrl+S`) to the start-screen composer footer.
// - Mounts `SideAgentsPageHold` for visual sidebar nesting and the Cmd+K `Side agents…` management/lock-reclaim sheet.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, CheckRow, pageHold } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { sideAgentCommands } from "./commands.ts";
import { SIDE_AGENT_SWITCHES, SideAgentToolsKind } from "./contract.ts";
import { SideAgentsPageHold } from "./manage-sheet.tsx";
import { messages } from "./messages.ts";
import { sideAgentsPlugin } from "./plugin.ts";
import { StartTogglePart } from "./start-toggle.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);

	switchesPage(self, SideAgentToolsKind, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: CallSplitIcon,
		switches: SIDE_AGENT_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("hiddenLine"),
		labels: {
			start: { label: messages.message("toolStart"), line: messages.message("toolStartLine") },
			send: { label: messages.message("toolSend"), line: messages.message("toolSendLine") },
			status: { label: messages.message("toolStatus"), line: messages.message("toolStatusLine") },
			stop: { label: messages.message("toolStop"), line: messages.message("toolStopLine") },
			list: { label: messages.message("toolList"), line: messages.message("toolListLine") },
			archive: { label: messages.message("toolArchive"), line: messages.message("toolArchiveLine") },
		},
	});

	composerPart(self, {
		slot: "below",
		part: sideAgentsPlugin.id("start-toggle"),
		component: StartTogglePart,
	});

	sideAgentCommands(self);
	pageHold(self, SideAgentsPageHold);
});
