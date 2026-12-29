// Searches Pi Roam's own message index, which keeps archived sessions' text, and answers only the sessions Pi Roam's
// archive list would show the person: each match's `ArchivedPlace` is asked for as that person, never as the server.

import {
	ArchivedList,
	ArchivedPlace,
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MatchFields } from "@earendil-works/pi-roam/v1/search";
import { ServerRuntime, uuidv7 } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ArchivedHit, ArchivedNames, ArchivedSearch, type ArchivedSession } from "./contract.ts";
import { bySession } from "./order.ts";
import { SearchIndex } from "./search-index.server.ts";

/** How many sessions' access is asked for at once. */
const ACCESS_BATCH = 16;

/** The most matches the index ranks at once. */
const MATCH_PAGE = 100;

type Hit = Pick<ArchivedHit, keyof typeof MatchFields>;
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
					const hits: Hit[] = [];
					// One session's many matches could fill a page of the ranking: ask on for the sessions it left out.
					for (let left = [...places.keys()]; left.length > 0; ) {
						const page = await index.visibleMatches({ query, sessions: left, limit: MATCH_PAGE }, ctx);
						hits.push(...page);
						const seen = new Set(page.map(({ session }) => session));
						if (page.length < MATCH_PAGE) break;
						left = left.filter((session) => !seen.has(session));
					}
					const { best, more } = bySession(hits);
					return [...best, ...more].slice(0, limit).map((hit) => ({ ...hit, ...places.get(hit.session)! }));
				},
			};
		},
		{ admit: peopleOnly },
	);
	host.serve(
		ArchivedNames,
		(_params, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return { list: (_args, ctx) => runtime.value.host.root(archivedSessions, ctx, { principal }) };
		},
		{ admit: peopleOnly },
	);
});

function peopleOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(
		principal.kind === "person" ? allow({ person: principal.person }) : deny("search-archived: people only"),
	);
}

/** Every session in the Archive list of `ctx`'s person. */
async function archivedSessions(ctx: Ctx<PiRoamPrincipal>): Promise<ArchivedSession[]> {
	const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
	const root = pi.info.value.workspace;
	pi.release();
	// A screen of its own: the list keeps one window per screen.
	const archived = await ctx.get(ArchivedList, { workspace: root, screen: uuidv7() });
	try {
		const watched = await archived.list.watch(ctx);
		try {
			let list = archived.list.value;
			while (list.moreAfter) {
				const shown = list;
				await archived.more(ctx);
				list = await until(archived.list, (now) => now !== shown, ctx);
			}
			const sessions = list.rows.filter(({ kind }) => kind === SessionWorkspace.name);
			const names = new Map<WorkspaceId, string>([[root, ""]]);
			for (const { parent } of sessions) if (!names.has(parent)) names.set(parent, await placeName(parent, ctx));
			return sessions.map(({ workspace, name, parent }) => ({
				session: sessionOf(workspace),
				name,
				place: names.get(parent)!,
			}));
		} finally {
			await watched.stop();
		}
	} finally {
		archived.release();
	}
}

async function placeName(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	try {
		const place = await ctx.get(Workspace, { workspace });
		try {
			return place.info.value.name;
		} finally {
			place.release();
		}
	} catch (error) {
		// A place above the person's own, or one gone since: the session is listed without it.
		if (isChordError(error) && error.code === "forbidden") return "";
		throw error;
	}
}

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
