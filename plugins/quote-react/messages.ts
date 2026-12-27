// Localized strings for the inline selection reaction popup.

import { quoteReactPlugin } from "./plugin.ts";

const en = {
	placeholder: "React…",
	ariaLabel: "Reaction to selected text",
	appendButton: "Append reaction to chat input",
	hintType: "Type to react · ↵ append",
	hintFocused: "↵ append · ⇧↵ line · esc",
};

export const messages = quoteReactPlugin.messages({
	en,
	de: {
		...en,
		placeholder: "Reagieren…",
		ariaLabel: "Reaktion auf ausgewählten Text",
		appendButton: "Reaktion an Chat-Eingabe anhängen",
		hintType: "Tippen zum Reagieren · ↵ anhängen",
		hintFocused: "↵ anhängen · ⇧↵ Zeile · Esc",
	},
});
