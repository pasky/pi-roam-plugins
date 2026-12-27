// UI messages for pasky.mood.

import { moodPlugin } from "./plugin.ts";

export const messages = moodPlugin.messages({
	en: {
		title: "Mood indicator",
		hidden: "No mood prompt applies here.",
		read: "Read",
		edit: "Edit",
		label: "Ask for mood markers",
		hint: "Ask the agent to include an emoji when its mood changes. Existing markers stay visible.",
		latest: (emoji: string) => `Latest mood: ${emoji}`,
	},
});
