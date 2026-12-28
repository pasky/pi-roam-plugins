// Web facet: applies mono transcript prose styling, preference rows in Settings → Transcript, and a toggle command.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	MonoAntialiased,
	MonoCodeWrap,
	MonoColumnWidth,
	MonoDarkCanvas,
	MonoHeadingStyle,
	MonoPhosphorGlow,
	MonoProseEnabled,
	MonoWideBlocks,
} from "./contract.ts";
import { MonoProseHold, ToggleMonoProse } from "./hold.tsx";
import { messages } from "./messages.ts";
import "./mono-prose.css";
import {
	MonoAntialiasedPicker,
	MonoCodeWrapPicker,
	MonoColumnWidthPicker,
	MonoDarkCanvasPicker,
	MonoHeadingStylePicker,
	MonoPhosphorGlowPicker,
	MonoProseEnabledPicker,
	MonoWideBlocksPicker,
} from "./pickers.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, MonoProseHold);
	command(self, ToggleMonoProse);
	preferenceView(self, {
		preference: MonoProseEnabled,
		title: messages.message("enabledTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("enabledHint"),
		component: MonoProseEnabledPicker,
	});
	preferenceView(self, {
		preference: MonoHeadingStyle,
		title: messages.message("headingsTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("headingsHint"),
		component: MonoHeadingStylePicker,
	});
	preferenceView(self, {
		preference: MonoPhosphorGlow,
		title: messages.message("glowTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("glowHint"),
		component: MonoPhosphorGlowPicker,
	});
	preferenceView(self, {
		preference: MonoDarkCanvas,
		title: messages.message("canvasTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("canvasHint"),
		component: MonoDarkCanvasPicker,
	});
	preferenceView(self, {
		preference: MonoAntialiased,
		title: messages.message("aaTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("aaHint"),
		component: MonoAntialiasedPicker,
	});
	preferenceView(self, {
		preference: MonoWideBlocks,
		title: messages.message("wideTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("wideHint"),
		component: MonoWideBlocksPicker,
	});
	preferenceView(self, {
		preference: MonoCodeWrap,
		title: messages.message("codeWrapTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("codeWrapHint"),
		component: MonoCodeWrapPicker,
	});
	preferenceView(self, {
		preference: MonoColumnWidth,
		title: messages.message("columnTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("columnHint"),
		component: MonoColumnWidthPicker,
	});
	self.contribute(Translations, messages.translations);
});
