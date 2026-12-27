// Web facet: mounts the selection-triggered quote reaction popup inside every session composer.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { quoteReactPlugin } from "./plugin.ts";
import { QuoteReactPart } from "./popup.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "below",
		part: quoteReactPlugin.id("popup"),
		component: QuoteReactPart,
	});
	self.contribute(Translations, messages.translations);
});
