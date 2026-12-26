// Page hold and command: mirrors the person's mono prose preferences onto `document.documentElement` data attributes
// and handles the "Toggle mono prose" command palette action.

import { type Command, TitleIcon, useAction, useCommand } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect } from "react";
import { MonoAntialiased, MonoDarkCanvas, MonoHeadingStyle, MonoPhosphorGlow, MonoProseEnabled } from "./contract.ts";
import { messages } from "./messages.ts";
import { monoProsePlugin } from "./plugin.ts";

/** Command palette toggle for mono transcript prose. */
export const ToggleMonoProse: Command = {
	id: monoProsePlugin.id("toggle"),
	title: messages.message("toggleCommand"),
	icon: TitleIcon,
};

/** Keeps root data attributes in sync with the person's preferences for the life of the page. */
export function MonoProseHold() {
	const [enabled, setEnabled] = usePreference(MonoProseEnabled);
	const [headings] = usePreference(MonoHeadingStyle);
	const [glow] = usePreference(MonoPhosphorGlow);
	const [canvas] = usePreference(MonoDarkCanvas);
	const [aa] = usePreference(MonoAntialiased);
	const action = useAction();

	useLayoutEffect(() => {
		const root = document.documentElement;
		root.dataset.paskyMonoProse = enabled;
		root.dataset.paskyMonoHeadings = headings;
		root.dataset.paskyMonoGlow = glow;
		root.dataset.paskyMonoCanvas = canvas;
		root.dataset.paskyMonoAa = aa;
		return () => {
			delete root.dataset.paskyMonoProse;
			delete root.dataset.paskyMonoHeadings;
			delete root.dataset.paskyMonoGlow;
			delete root.dataset.paskyMonoCanvas;
			delete root.dataset.paskyMonoAa;
		};
	}, [enabled, headings, glow, canvas, aa]);

	useCommand(ToggleMonoProse, () => action.run((ctx) => setEnabled(enabled === "on" ? "off" : "on", ctx)));
	return null;
}
