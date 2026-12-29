// Server facet: registers the mono prose preferences.
// roam-test: keeps no state
// (One test server then serves case after case instead of a new one for each.)

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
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

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [
		MonoProseEnabled,
		MonoHeadingStyle,
		MonoPhosphorGlow,
		MonoDarkCanvas,
		MonoAntialiased,
		MonoWideBlocks,
		MonoCodeWrap,
		MonoColumnWidth,
	]);
});
