// Web facet: declares the Quick new project… command and mounts its global page hold.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { QuickNewProject, QuickProjectHold } from "./quick-project-page.tsx";

export default defineFacet((_host, self) => {
	command(self, QuickNewProject);
	pageHold(self, QuickProjectHold);
	self.contribute(Translations, messages.translations);
});
