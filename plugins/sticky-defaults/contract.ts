// Shared contract for pasky.sticky-defaults: worker-only server endpoint that syncs a new person-started session's
// model back to its parent workspace's nearest Session defaults thing.

import { bool, method, obj, PersonId, Server, SessionId } from "@earendil-works/pi-roam/v1";
import { stickyDefaultsPlugin } from "./plugin.ts";

/**
 * Worker-only server endpoint for syncing a brand-new session's starting model to its parent's nearest
 * `Session defaults` thing. Admitted only for the session's own worker.
 */
export const StickyDefaultsWorker = stickyDefaultsPlugin.remote("worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/**
		 * Records `session` as seen and, if `person` has Edit on the parent's nearest `Session defaults` and the
		 * session's starting model differs, updates that defaults thing's `model` field. Idempotent per session.
		 */
		sync: method(obj({ person: PersonId }), obj({ updated: bool() })),
	},
});
