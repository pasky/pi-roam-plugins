// Web facet: the page hold that keeps recently visited sessions connected.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { KeepWarmHold } from "./hold.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, KeepWarmHold);
});
