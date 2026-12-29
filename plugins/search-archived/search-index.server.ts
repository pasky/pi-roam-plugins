// `pi.search`'s server-local index, copied from its private `own.ts` and `own.server.ts`. Chord binds a local contract
// only when all of it matches, so the members unused here are declared too. After an update that changes it, our search
// can't be held and Pi Roam's own page answers the command again. The index checks no access.

import type { EntryId } from "@earendil-works/pi-durable";
import {
	arr,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	plugin,
	QUERY_MAX,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { HistoryMatches, HistoryQueryFields, MatchFields } from "@earendil-works/pi-roam/v1/search";

const Through = int<EntryId | 0>({ min: 0 });
const Generation = str({ min: 36, max: 36 });
const Bookmark = obj({ generation: Generation, through: Through });
const AvailableBookmark = union([Bookmark, nul()]);
const Message = obj({
	entry: int<EntryId>({ min: 1 }),
	role: oneOf("user", "assistant"),
	messageAt: EpochMs,
	text: str(),
});
const Batch = obj({
	session: SessionId,
	conversation: ConversationKey,
	generation: Generation,
	after: Through,
	through: Through,
	messages: arr(Message, { max: 200 }),
});
const Trim = obj({ session: SessionId, conversation: ConversationKey, bookmark: Bookmark, through: Through });
const Query = str({ max: QUERY_MAX });
const MatchLimit = int({ min: 1, max: 100 });
const Candidates = arr(obj(MatchFields));

export const SearchIndex = plugin("pi.search").local("index", {
	version: 1,
	params: {},
	members: {
		bookmark: method(obj({ session: SessionId, conversation: ConversationKey }), AvailableBookmark),
		index: method(Batch, AvailableBookmark),
		trim: method(Trim, AvailableBookmark),
		remove: method(obj({ session: SessionId })),
		matches: method(obj({ query: Query, offset: int({ min: 0 }), limit: MatchLimit }), Candidates),
		matchingSessions: method(obj({ query: Query }), arr(SessionId)),
		visibleMatches: method(obj({ query: Query, sessions: arr(SessionId), limit: MatchLimit }), Candidates),
		history: method(obj({ session: SessionId, ...HistoryQueryFields }), HistoryMatches),
	},
});
