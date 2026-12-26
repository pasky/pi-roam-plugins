// Web facet: declares the keyboard-flow commands and mounts the headless session controller inside every session.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { keyboardFlowCommands } from "./commands.ts";
import { EmptyIcon, EmptyPane, KeyboardFlowController, KeyboardFlowPart } from "./flow.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	keyboardFlowCommands(self);
	self.contribute(SessionParts, [
		sidePart({
			token: KeyboardFlowPart,
			title: messages.message("partTitle"),
			icon: EmptyIcon,
			component: EmptyPane,
			opens: "open",
			commands: KeyboardFlowController,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
