// The page's search of archived sessions. Pi Roam's own `SessionSearch` answers for the live ones.

import type { Static } from "@earendil-works/pi-roam/v1";
import { arr, int, method, obj, PersonId, QUERY_MAX, Server, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MatchFields } from "@earendil-works/pi-roam/v1/search";
import { searchArchivedPlugin } from "./plugin.ts";

/** A matching message, its session's name, and the live place a restore puts the session back in. */
const ArchivedHit = obj({ ...MatchFields, title: str(), parent: WorkspaceId });
export type ArchivedHit = Static<typeof ArchivedHit>;

/** Searches the archived sessions the person holding it could restore or see in an archive list. */
export const ArchivedSearch = searchArchivedPlugin.remote("sessions", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: {
		search: method(obj({ query: str({ max: QUERY_MAX }), limit: int({ min: 1, max: 100 }) }), arr(ArchivedHit)),
	},
});
