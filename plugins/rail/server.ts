// Server facet: registers the Selection the page's rail tweaks read.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { RailRows } from "./contract.ts";

export default defineFacet((host) => {
	serveSelections(host, [RailRows]);
});
