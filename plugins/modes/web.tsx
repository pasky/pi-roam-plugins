// Web facet for pasky.modes:
// - Registers the `pasky.modes.modes` configuration Thing page (Settings + Override-here make form).
// - Bridges headless `ModelCommands` so Start screen, Main sessions, and Subagent panes share live mode switching.
// - Contributes the mode switcher pill + composer box color tint in `ComposerParts` (`slot: "footer"`).
// - Registers commands (`Ctrl+Space` Cycle mode, Select mode…, Configure modes…) and `@mode` mentions.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, LayersIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ModelCommands } from "@earendil-works/pi-roam/v1/web/providers";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { modesCommands } from "./commands.ts";
import { ModesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModeFooterPart } from "./mode-footer.tsx";
import { modeMentionPage } from "./mode-mention-web.tsx";
import { ModeModelCommands } from "./model-bridge.tsx";
import { ModesMake, ModesSettings } from "./modes-form.tsx";
import { READ_MODES } from "./nearest-modes.ts";
import { modesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, ModesKind, {
		title: messages.message("modesTitle"),
		icon: LayersIcon,
		views: [],
		configuration: true,
		make: { component: ModesMake },
		settings: { component: ModesSettings, read: READ_MODES },
		hiddenLine: messages.message("modesHidden"),
	});

	self.contribute(Components, [componentOf(ModelCommands, ModeModelCommands, { replaces: true })]);

	composerPart(self, {
		slot: "footer",
		part: modesPlugin.id("switcher"),
		component: ModeFooterPart,
	});

	modesCommands(self);
	modeMentionPage(self);
	self.contribute(Translations, messages.translations);
});
