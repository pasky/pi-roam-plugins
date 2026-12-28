// Server facet: registers the mono prose preferences.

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
