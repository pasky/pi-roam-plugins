// Searches Pi Roam's own message index, which keeps archived sessions' text, and answers only the sessions Pi Roam's
// archive list would show the person: each match's `ArchivedPlace` is asked for as that person, never as the server.

import {
	ArchivedPlace,
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ArchivedSearch } from "./contract.ts";
import { SearchIndex } from "./search-index.server.ts";

/** How many sessions' access is asked for at once. */
const ACCESS_BATCH = 16;

type Place = { readonly title: string; readonly parent: WorkspaceId };

export default defineFacet((host) => {
	host.serve(
		ArchivedSearch,
		(_params, principal, _admitted, self) => {
			const index = self.get(SearchIndex, {});
			const runtime = self.registry(ServerRuntime);
			return {
				search: async ({ query, limit }, ctx) => {
					const candidates = await index.matchingSessions({ query }, ctx);
					const places = await runtime.value.host.root((asked) => archivedPlaces(candidates, asked), ctx, {
						principal,
					});
					if (places.size === 0) return [];
					const hits = await index.visibleMatches({ query, sessions: [...places.keys()], limit }, ctx);
					return hits.map((hit) => ({ ...hit, ...places.get(hit.session)! }));
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" ? allow({ person: principal.person }) : deny("search-archived: people only"),
				),
		},
	);
});

/** Those of `sessions` that are archived and shown to `ctx`'s person. */
async function archivedPlaces(
	sessions: readonly SessionId[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Map<SessionId, Place>> {
	const found = new Map<SessionId, Place>();
	for (let at = 0; at < sessions.length; at += ACCESS_BATCH) {
		ctx.abortSignal?.throwIfAborted();
		const batch = sessions.slice(at, at + ACCESS_BATCH);
		const places = await Promise.all(batch.map((session) => archivedPlace(session, ctx)));
		for (const [i, place] of places.entries()) if (place !== undefined) found.set(batch[i]!, place);
	}
	return found;
}

async function archivedPlace(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<Place | undefined> {
	try {
		const place = await ctx.get(ArchivedPlace, { workspace: session });
		try {
			// The frame that takes the access away carries no parent.
			if (place.state.value.kind !== "live" || place.parent.value === "") return undefined;
			return { title: place.name.value, parent: place.parent.value };
		} finally {
			place.release();
		}
	} catch (error) {
		// Live, inside an archived place, or not this person's to see.
		if (isChordError(error) && error.code === "forbidden") return undefined;
		throw error;
	}
}
