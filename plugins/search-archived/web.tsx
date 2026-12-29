// Takes over Cmd+K's Search messages…: same command, but its page lists matches in archived sessions below the live ones.
// The page runs a command's newest mounted handler. Ours mounts once the server answered, after Pi Roam's own, which
// keeps working whenever ours isn't there.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, pageHold, useCommand, useComponent, useHeld } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { ArchivedSearch } from "./contract.ts";
import { messages } from "./messages.ts";
import { SearchPage } from "./search-page.tsx";

/** `pi.search`'s command by its id. It is declared there; only its handler is ours. */
const SearchMessages: Command = { id: "pi.search.messages", title: messages.message("searchMessages") };

function SearchHold() {
	const link = useComponent(TranscriptEntryLink);
	const ready = useHeld(ArchivedSearch, {}, []).kind === "ready";
	useCommand(SearchMessages, link && ready ? () => ({ page: <SearchPage /> }) : undefined);
	return null;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, SearchHold);
});
