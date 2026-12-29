// Takes over Cmd+K's Search messages… (same command, our page) and adds archived sessions to the names Cmd+K finds.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, pageHold, useCommand, useComponent, useHeld } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { archivedNames } from "./archived-names.ts";
import { ArchivedSearch } from "./contract.ts";
import { messages } from "./messages.ts";
import { RestoreHold } from "./restore-hold.ts";
import { SearchPage } from "./search-page.tsx";

/** `pi.search`'s command by its id. It is declared there; only its handler is ours. */
const SearchMessages: Command = { id: "pi.search.messages", title: messages.message("searchMessages") };

/**
 * The page runs a command's newest mounted handler, and built-in plugins' holds mount first. Ours comes only once the
 * server answered: until then, and wherever it can't, Pi Roam's own stays.
 */
function SearchHold() {
	const link = useComponent(TranscriptEntryLink);
	const ready = useHeld(ArchivedSearch, {}, []).kind === "ready";
	useCommand(SearchMessages, link && ready ? () => ({ page: <SearchPage /> }) : undefined);
	return null;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, SearchHold);
	pageHold(self, RestoreHold);
	archivedNames(self);
});
