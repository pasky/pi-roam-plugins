// What the page asks: messages in live and archived sessions ranked together, and archived sessions' names.

import type { Static } from "@earendil-works/pi-roam/v1";
import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	PersonId,
	QUERY_MAX,
	Server,
	SessionId,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MatchFields } from "@earendil-works/pi-roam/v1/search";
import { searchArchivedPlugin } from "./plugin.ts";

/**
 * A matching message with its session's name and the places above it below Global, top down; `archivedIn`: the live
 * place a restore puts an archived session back in, `null` for a live session.
 */
const Hit = obj({ ...MatchFields, title: str(), path: arr(str()), archivedIn: union([WorkspaceId, nul()]) });
export type Hit = Static<typeof Hit>;

/** The hits shown, in how many sessions the words were found, and whether more may match (`cut`: the index stops at a page). */
const Found = obj({ hits: arr(Hit), sessions: int({ min: 0 }), cut: bool() });
export type Found = Static<typeof Found>;

/** Searches the messages of the live sessions the person holding it may read and the archived ones they may see. */
export const MessageSearch = searchArchivedPlugin.remote("messages", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: { search: method(obj({ query: str({ max: QUERY_MAX }), limit: int({ min: 1, max: 100 }) }), Found) },
});

/** An archived session by name, with the live place it is in (`""`: Global). */
const ArchivedSession = obj({ session: SessionId, name: str(), place: str(), archivedAt: EpochMs });
export type ArchivedSession = Static<typeof ArchivedSession>;

/**
 * The names of every archived session the person holding it sees in their Archive list, the newest archived first. Apart
 * from `MessageSearch`, so it works without Pi Roam's private index.
 */
export const ArchivedNames = searchArchivedPlugin.remote("names", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: { list: method(obj({}), arr(ArchivedSession)) },
});
