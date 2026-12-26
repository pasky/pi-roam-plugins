// Web facet for pasky.session-summary: registers session-summary Cmd+K commands, mounts the composer bridge/widget,
// adds the ShowSummaryWidget preference row, and adds the global Session summary settings section.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, command } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection, preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ShowSummaryWidget } from "./contract.ts";
import { messages } from "./messages.ts";
import { sessionSummaryPlugin } from "./plugin.ts";
import { SessionSummarySettingsSection, ShowWidgetPicker } from "./summary-settings.tsx";
import {
	ResetSummaryCommand,
	SummaryComposerPart,
	SummaryStatusCommand,
	UpdateSummaryCommand,
} from "./summary-widget.tsx";

export default defineFacet((_host, self) => {
	command(self, UpdateSummaryCommand);
	command(self, ResetSummaryCommand);
	command(self, SummaryStatusCommand);

	composerPart(self, {
		slot: "below",
		part: sessionSummaryPlugin.id("widget"),
		component: SummaryComposerPart,
	});

	preferenceView(self, {
		preference: ShowSummaryWidget,
		title: messages.message("showWidgetTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("showWidgetHint"),
		component: ShowWidgetPicker,
	});

	preferenceSection(self, {
		name: "session-summary",
		title: messages.message("sectionTitle"),
		icon: AutoAwesomeIcon,
		component: SessionSummarySettingsSection,
	});

	self.contribute(Translations, messages.translations);
});
