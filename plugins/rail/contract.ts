// What the server and the page share: the Selection of every live project and session the viewer reaches.

import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { railPlugin } from "./plugin.ts";

/** Every live project and session, in id order (activity never reorders it, so its pages stay put). */
export const RailRows = railPlugin.selection("rows", {
	kinds: [SessionWorkspace, Project],
	depth: "below",
	sort: [],
});
