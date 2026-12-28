// Web facet: the page hold, the jump command and the project rows' look.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows } from "@earendil-works/pi-roam/v1/web/coding";
import { RailHold } from "./hold.tsx";
import { JumpToSession } from "./jump.tsx";
import { messages } from "./messages.ts";
import { ProjectAge, ProjectMark } from "./project-row.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, RailHold);
	command(self, JumpToSession);
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailRows, [{ kind: Project.name, mark: ProjectMark, line: ProjectAge }]);
});
