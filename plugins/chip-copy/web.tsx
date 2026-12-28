// Web facet: right-click selects a chip, and a selected chip looks selected.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import "./chip-copy.css";
import { ChipCopyHold } from "./hold.ts";

export default defineFacet((_host, self) => {
	pageHold(self, ChipCopyHold);
});
