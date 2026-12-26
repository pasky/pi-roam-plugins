// Texts for commands and the hidden session side-part registration.

import { keyboardFlowPlugin } from "./plugin.ts";

const en = {
	partTitle: "Keyboard flow",
	toggleTerminal: "Toggle terminal",
	focusPrompt: "Focus chat prompt",
	previousResponse: "Previous response",
	nextResponse: "Next response",
};

export const messages = keyboardFlowPlugin.messages({
	en,
	de: {
		...en,
		partTitle: "Tastaturfluss",
		toggleTerminal: "Terminal umschalten",
		focusPrompt: "Chat-Eingabe fokussieren",
		previousResponse: "Vorherige Antwort",
		nextResponse: "Nächste Antwort",
	},
});
