// Page hold and command: draws the code blocks' wrap toggles, mirrors the person's mono prose preferences onto `document.documentElement` data attributes
// and handles the "Toggle mono prose" command palette action.

import { type Command, TitleIcon, useAction, useCommand } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useLayoutEffect } from "react";
import { CodeWrapToggles } from "./code-wrap.tsx";
import {
	MonoAntialiased,
	MonoCodeWrap,
	MonoColumnWidth,
	MonoDarkCanvas,
	MonoHeadingStyle,
	MonoPhosphorGlow,
	MonoProseEnabled,
	MonoWideBlocks,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { monoProsePlugin } from "./plugin.ts";
import { watchWideTables } from "./wide-tables.ts";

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
	const [wide] = usePreference(MonoWideBlocks);
	const [codeWrap] = usePreference(MonoCodeWrap);
	const [column] = usePreference(MonoColumnWidth);
	const action = useAction();

	useLayoutEffect(() => {
		const root = document.documentElement;
		root.dataset.paskyMonoProse = enabled;
		root.dataset.paskyMonoHeadings = headings;
		root.dataset.paskyMonoGlow = glow;
		root.dataset.paskyMonoCanvas = canvas;
		root.dataset.paskyMonoAa = aa;
		root.dataset.paskyMonoWide = wide;
		root.dataset.paskyMonoColumn = column;
		return () => {
			delete root.dataset.paskyMonoProse;
			delete root.dataset.paskyMonoHeadings;
			delete root.dataset.paskyMonoGlow;
			delete root.dataset.paskyMonoCanvas;
			delete root.dataset.paskyMonoAa;
			delete root.dataset.paskyMonoWide;
			delete root.dataset.paskyMonoColumn;
		};
	}, [enabled, headings, glow, canvas, aa, wide, column]);

	useEffect(() => {
		if (wide !== "on") return undefined;
		return watchWideTables(document);
	}, [wide]);

	useCommand(ToggleMonoProse, () => action.run((ctx) => setEnabled(enabled === "on" ? "off" : "on", ctx)));
	return <CodeWrapToggles wrapByDefault={codeWrap === "on"} />;
}
