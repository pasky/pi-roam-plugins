// Texts for the hidden session side-part registration.

import { autoOpenPlugin } from "./plugin.ts";

const en = {
	watcherTitle: "Auto-open things",
};

export const messages = autoOpenPlugin.messages({
	en,
	de: {
		...en,
		watcherTitle: "Dinge automatisch öffnen",
	},
});
