// Page hold and commands: mirrors quiet-work preferences onto root data attributes, maintains the scrollbar edge tick,
// and wires the Cmd+K toggle and jump-to-last-response commands.

import {
	ArrowUpwardIcon,
	AutoAwesomeIcon,
	type Command,
	useAction,
	useCommand,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useLayoutEffect } from "react";
import { QuietWorkEdgeTick, QuietWorkEnabled, QuietWorkRecess } from "./contract.ts";
import { jumpToVisibleLastAnswer, observeTranscriptEdgeTicks } from "./edge-tick.ts";
import { messages } from "./messages.ts";
import { quietWorkPlugin } from "./plugin.ts";

/** Command palette toggle for quiet work styling. */
export const ToggleQuietWork: Command = {
	id: quietWorkPlugin.id("toggle"),
	title: messages.message("toggleCommand"),
	icon: AutoAwesomeIcon,
};

/** Command palette shortcut to scroll directly to the start of the latest final model response. */
export const JumpToLastResponse: Command = {
	id: quietWorkPlugin.id("jump-last-response"),
	title: messages.message("jumpCommand"),
	icon: ArrowUpwardIcon,
};

/** Keeps root data attributes and the scrollbar edge tick in sync with preferences for the life of the page. */
export function QuietWorkHold() {
	const [enabled, setEnabled] = usePreference(QuietWorkEnabled);
	const [recess] = usePreference(QuietWorkRecess);
	const [edgeTick] = usePreference(QuietWorkEdgeTick);
	const { t } = useMessages(messages);
	const action = useAction();

	useLayoutEffect(() => {
		const root = document.documentElement;
		root.dataset.paskyQuietWork = enabled;
		root.dataset.paskyQuietRecess = recess;
		return () => {
			delete root.dataset.paskyQuietWork;
			delete root.dataset.paskyQuietRecess;
		};
	}, [enabled, recess]);

	const finalLabel = t("tickFinalLabel");
	const noteLabel = t("tickNoteLabel");
	const userLabel = t("tickUserLabel");
	useEffect(() => {
		if (edgeTick !== "on") return;
		return observeTranscriptEdgeTicks({ final: finalLabel, note: noteLabel, user: userLabel });
	}, [edgeTick, finalLabel, noteLabel, userLabel]);

	useCommand(ToggleQuietWork, () => action.run((ctx) => setEnabled(enabled === "on" ? "off" : "on", ctx)));
	useCommand(JumpToLastResponse, () => {
		jumpToVisibleLastAnswer();
	});
	return null;
}
