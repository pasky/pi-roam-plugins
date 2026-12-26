// Server facet: registers the inline preview preferences.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { FilePreviewLines, PreviewLines, WrapLines } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [PreviewLines, FilePreviewLines, WrapLines]);
});
