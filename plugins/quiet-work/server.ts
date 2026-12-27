// Server facet: registers the quiet work preferences.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { QuietWorkEdgeTick, QuietWorkEnabled, QuietWorkRecess } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [QuietWorkEnabled, QuietWorkRecess, QuietWorkEdgeTick]);
});
