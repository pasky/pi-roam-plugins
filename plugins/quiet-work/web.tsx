// Web facet: applies quiet-work transcript styling, scrollbar edge tick, Settings → Transcript rows, and Cmd+K commands.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { QuietWorkEdgeTick, QuietWorkEnabled, QuietWorkRecess } from "./contract.ts";
import { JumpToLastResponse, QuietWorkHold, ToggleQuietWork } from "./hold.tsx";
import { messages } from "./messages.ts";
import { QuietWorkEdgeTickPicker, QuietWorkEnabledPicker, QuietWorkRecessPicker } from "./pickers.tsx";
import "./quiet-work.css";

export default defineFacet((_host, self) => {
	pageHold(self, QuietWorkHold);
	command(self, ToggleQuietWork);
	command(self, JumpToLastResponse);
	preferenceView(self, {
		preference: QuietWorkEnabled,
		title: messages.message("enabledTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("enabledHint"),
		component: QuietWorkEnabledPicker,
	});
	preferenceView(self, {
		preference: QuietWorkRecess,
		title: messages.message("recessTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("recessHint"),
		component: QuietWorkRecessPicker,
	});
	preferenceView(self, {
		preference: QuietWorkEdgeTick,
		title: messages.message("edgeTickTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("edgeTickHint"),
		component: QuietWorkEdgeTickPicker,
	});
	self.contribute(Translations, messages.translations);
});
