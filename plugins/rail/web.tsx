// Web facet: the page hold and the project rows' look.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows } from "@earendil-works/pi-roam/v1/web/coding";
import { RailHold } from "./hold.tsx";
import { ProjectAge, ProjectMark } from "./project-row.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, RailHold);
	self.contribute(CodingRailRows, [{ kind: Project.name, mark: ProjectMark, line: ProjectAge }]);
});
