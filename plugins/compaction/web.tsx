// Web facet for pasky.compaction: registers the `Compaction policy` configuration Thing page.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LayersIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CompactionKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { CompactionMake, CompactionSettings, READ_POLICY } from "./policy-form.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, CompactionKind, {
		title: messages.message("policyTitle"),
		icon: LayersIcon,
		views: [],
		configuration: true,
		make: { component: CompactionMake },
		settings: { component: CompactionSettings, read: READ_POLICY },
		hiddenLine: messages.message("policyHidden"),
	});

	self.contribute(Translations, messages.translations);
});
