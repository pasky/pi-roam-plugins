// The nearest Mood indicator configuration controls the agent's prompt, not one reader's view.

import { admin, bool, editor, type IdOf, method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { moodPlugin } from "./plugin.ts";

export const MoodSettings = obj({ enabled: bool() });

export const MoodKind = moodPlugin.thing("indicator", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { enabled: bool() },
	methods: { set: method(MoodSettings) },
	ticks: {
		read: { label: messages.message("read"), gives: ["enabled"], atLeast: viewer },
		edit: { label: messages.message("edit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	input: MoodSettings,
	seed: { name: "Mood indicator", input: { enabled: true } },
});

export const MoodId = str<IdOf<typeof MoodKind>>();
