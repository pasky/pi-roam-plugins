// The page hold: follows every live project and session, shares what the rail tweaks derive from them, and writes the
// per-row style rules (rules by row id, so nothing here touches the DOM React draws).

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useAction, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { RailRows } from "./contract.ts";
import { emptyLastCss, railStore, tweaksOf } from "./model.ts";
import { railPlugin } from "./plugin.ts";
import "./rail.css";

/** One list for the page's life, whatever screen shows. */
const SCREEN = railPlugin.id("rail");

export function RailHold() {
	const list = useSelection(RailRows, { workspace: PI_WORKSPACE, screen: SCREEN });
	const { overlap } = useAction();
	const more = list.kind === "ready" && list.moreAfter ? list.more : undefined;
	const loaded = list.kind === "ready" ? list.rows.length : 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `loaded` asks for the page after each one that arrives.
	useEffect(() => {
		if (more !== undefined) void overlap(more);
	}, [more, loaded, overlap]);
	// Only a whole list says a project is empty.
	const rows = list.kind === "ready" && !list.moreAfter ? list.rows : undefined;
	const tweaks = useMemo(() => (rows === undefined ? undefined : tweaksOf(rows)), [rows]);
	useEffect(() => {
		if (tweaks !== undefined) railStore.write(tweaks);
	}, [tweaks]);
	const css = tweaks === undefined ? "" : emptyLastCss(tweaks);
	useLayoutEffect(() => {
		// A constructed sheet: the page's content security policy refuses an inline style element.
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets.push(sheet);
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [css]);
	return null;
}
