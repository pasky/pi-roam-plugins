// What the server and the page share: the Selection of every live project and session the viewer reaches, and the live
// sessions' numbers.

import { arr, obj, Server } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SessionNumber } from "./numbering.ts";
import { railPlugin } from "./plugin.ts";

/** Every live project and session, in id order (activity never reorders it, so its pages stay put). */
export const RailRows = railPlugin.selection("rows", {
	kinds: [SessionWorkspace, Project],
	depth: "below",
	sort: [],
});

/** Every live session's number, the same for everyone on every device. */
export const SessionNumbers = railPlugin.remote("session-numbers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { numbers: arr(SessionNumber) },
	methods: {},
	ticks: { read: { gives: ["numbers"] as const } },
});
