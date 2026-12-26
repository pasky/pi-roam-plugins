// Web facet: mounts the headless session watcher inside every session view with a side area.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { AutoOpenWatcher, EmptyIcon, EmptyPane, WatcherPart } from "./watcher.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: WatcherPart,
			title: messages.message("watcherTitle"),
			icon: EmptyIcon,
			component: EmptyPane,
			opens: "open",
			commands: AutoOpenWatcher,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
