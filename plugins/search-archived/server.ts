// Searches Pi Roam's own message index, which checks no access and keeps archived sessions' text. A live session's
// matches need Read there (`SessionAccess`), an archived one's a place in the person's Archive list (`ArchivedPlace`),
// both asked for as that person, never as the server.

import {
	type AdmitSelf,
	ArchivedList,
	ArchivedPlace,
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	isChordError,
	Locate,
	NOT_ASKED,
	PI_WORKSPACE,
	Pi,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MatchFields } from "@earendil-works/pi-roam/v1/search";
import { callerKey, OwnerAccess, ServerRuntime, SessionAccess, uuidv7 } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ArchivedNames, type ArchivedSession, type Hit, MessageSearch } from "./contract.ts";
import { bestOfEachFirst } from "./order.ts";
import { SearchIndex } from "./search-index.server.ts";

/** How many sessions' access is asked for at once. */
const ACCESS_BATCH = 16;

/** The most matches the index ranks at once. */
const MATCH_PAGE = 100;

/** The most pages ranked for one search: each ranks every match anew, 80 ms where 18,000 messages match. */
const PAGES_MAX = 5;

/** How often a search starts over because its sessions changed. */
const TRIES_MAX = 3;

type Match = Pick<Hit, keyof typeof MatchFields>;
/** Where a session a person may find is: live, with its agent thing, or archived. */
type Place =
	| { readonly kind: "live"; readonly agentThing: ThingId }
	| { readonly kind: "archived"; readonly title: string; readonly parent: WorkspaceId };

export default defineFacet((host) => {
	host.serve(
		MessageSearch,
		(_params, principal, _admitted, self) => {
			const index = self.get(SearchIndex, {});
			const runtime = self.registry(ServerRuntime);
			return {
				search: async ({ query, limit }, ctx) => {
					const candidates = await index.matchingSessions({ query }, ctx);
					return runtime.value.host.root(
						async (asked) => {
							// Sessions are archived, restored and shared meanwhile: once one of those shown changed, look anew.
							for (let tries = 1; ; tries++) {
								const places = await placesOf(candidates, principal, asked);
								const { matches, all } = await ranked([...places.keys()], limit, (sessions) =>
									index.visibleMatches({ query, sessions, limit: MATCH_PAGE }, ctx),
								);
								const shown = matches.slice(0, limit);
								const hits = await described(shown, places, asked);
								const wanted = [...new Set(shown.map(({ session }) => session))];
								const now = await placesOf(wanted, principal, asked);
								const kept = new Set(
									hits
										.map(({ session }) => session)
										.filter((session) => now.get(session)?.kind === places.get(session)?.kind),
								);
								if (kept.size < wanted.length && tries < TRIES_MAX) continue;
								return {
									hits: hits.filter(({ session }) => kept.has(session)),
									sessions: places.size - (wanted.length - kept.size),
									cut: !all || matches.length > limit,
								};
							}
						},
						ctx,
						{ principal },
					);
				},
			};
		},
		{ admit: ownersOnly },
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

/**
 * An owner is Admin everywhere, so may read whatever is archived. Anyone else's Read on an archived session's agent
 * can't be asked: they keep Pi Roam's own search, of live sessions.
 */
function ownersOnly(_params: object, principal: PiRoamPrincipal, self: AdmitSelf) {
	if (principal.kind !== "person") return constant(deny("search-archived: people only"));
	const { owner } = self.get(OwnerAccess, { callerKey: callerKey(principal) });
	return self.derive([owner], ([owns]) =>
		owns ? allow({ person: principal.person }) : deny("search-archived: owners only"),
	);
}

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
			const parents = [...new Set(sessions.map(({ parent }) => parent))].filter((parent) => !names.has(parent));
			await Promise.all(parents.map(async (parent) => names.set(parent, await placeName(parent, ctx))));
			return sessions.map(({ workspace, name, parent, archivedAt }) => ({
				session: sessionOf(workspace),
				name,
				place: names.get(parent)!,
				archivedAt,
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

/**
 * The matches in `sessions`, each session's best first, then by rank; `all`: none left out. The index ranks a page at a
 * time, which one session's many matches could fill: it is asked on for the sessions left out, up to `limit` of them and `PAGES_MAX` times.
 */
async function ranked(
	sessions: readonly SessionId[],
	limit: number,
	pageOf: (sessions: SessionId[]) => Promise<readonly Match[]>,
): Promise<{ readonly matches: Match[]; readonly all: boolean }> {
	const matches: Match[] = [];
	const seen = new Set<SessionId>();
	let all = true;
	for (let left = [...sessions], pages = 0; left.length > 0 && seen.size < limit && pages < PAGES_MAX; pages++) {
		const page = await pageOf(left);
		for (const match of page) {
			matches.push(match);
			seen.add(match.session);
		}
		if (page.length < MATCH_PAGE) break;
		all = false;
		left = left.filter((session) => !seen.has(session));
	}
	return { matches: bestOfEachFirst(matches), all };
}

/** Those of `sessions` that `ctx`'s person may find, and where they are. */
async function placesOf(
	sessions: readonly SessionId[],
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Map<SessionId, Place>> {
	const found = new Map<SessionId, Place>();
	for (let at = 0; at < sessions.length; at += ACCESS_BATCH) {
		ctx.abortSignal?.throwIfAborted();
		const batch = sessions.slice(at, at + ACCESS_BATCH);
		const places = await Promise.all(
			batch.map(async (session) => (await livePlace(session, principal, ctx)) ?? archivedPlace(session, ctx)),
		);
		for (const [i, place] of places.entries()) if (place !== undefined) found.set(batch[i]!, place);
	}
	return found;
}

/** The matches with their sessions' names and places; one whose session went from the person's sight is left out. */
async function described(
	matches: readonly Match[],
	places: ReadonlyMap<SessionId, Place>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Hit[]> {
	const sessions = [...new Set(matches.map(({ session }) => session))];
	const labels = new Map<SessionId, Pick<Hit, "title" | "path" | "archivedIn">>();
	for (let at = 0; at < sessions.length; at += ACCESS_BATCH)
		await Promise.all(
			sessions.slice(at, at + ACCESS_BATCH).map(async (session) => {
				const place = places.get(session)!;
				if (place.kind === "live") {
					const names = await pathNames({ workspace: session, thing: place.agentThing }, ctx);
					if (names !== undefined)
						labels.set(session, { title: names.at(-1)!, path: names.slice(0, -1), archivedIn: null });
				} else {
					const path = (await pathNames({ workspace: place.parent }, ctx)) ?? [];
					labels.set(session, { title: place.title, path, archivedIn: place.parent });
				}
			}),
		);
	return matches.flatMap((match) => {
		const label = labels.get(match.session);
		return label === undefined ? [] : [{ ...match, ...label }];
	});
}

/** The names from below Global down to `at`, as `ctx`'s person sees them; none where they have no role. */
async function pathNames(
	at: { readonly workspace: WorkspaceId; readonly thing?: ThingId },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string[] | undefined> {
	return unlessForbidden(async () => {
		const locate = await ctx.get(Locate, { ...NOT_ASKED, ...at });
		try {
			const located = locate.state.value.kind === "live" ? locate.located.value : undefined;
			if (located?.kind !== "ready") return undefined;
			return located.path.filter(({ kind }) => kind !== Pi.name).map(({ name }) => name);
		} finally {
			locate.release();
		}
	});
}

/** A live session the person has Read in. */
async function livePlace(
	session: SessionId,
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Place | undefined> {
	return unlessForbidden(async () => {
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
		try {
			const given = access.state.value.kind === "live" ? access.answer.value : null;
			return given?.ticks.includes("read") ? { kind: "live", agentThing: given.agentThing } : undefined;
		} finally {
			access.release();
		}
	});
}

async function unlessForbidden<T>(read: () => Promise<T>): Promise<T | undefined> {
	try {
		return await read();
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return undefined;
		throw error;
	}
}

/** An archived session in the person's Archive list; none for one inside an archived place. */
async function archivedPlace(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<Place | undefined> {
	return unlessForbidden(async () => {
		const place = await ctx.get(ArchivedPlace, { workspace: session });
		try {
			// The frame that takes the access away carries no parent.
			if (place.state.value.kind !== "live" || place.parent.value === "") return undefined;
			return { kind: "archived", title: place.name.value, parent: place.parent.value };
		} finally {
			place.release();
		}
	});
}
