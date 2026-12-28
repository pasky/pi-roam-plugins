// Server facet: registers the preferences.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { CallDurations, MarginTimestamps } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [CallDurations, MarginTimestamps]);
});
