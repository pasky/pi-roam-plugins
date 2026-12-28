// Server facet: registers the Selection the rail tweaks read, and numbers the live sessions. The numbering follows that
// Selection as the server, and frees a number only once the things layer says its session is archived or gone: a list that
// is still loading, or empty while the plugin reloads, never renumbers anything.

import {
	allow,
	arr,
	constant,
	contribute,
	defineFacet,
	deny,
	json,
	method,
	obj,
	PI_WORKSPACE,
	queries,
	query,
	reportError,
	SelectionList,
	SessionId,
	sessionOf,
	str,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { RailRows, SessionNumbers } from "./contract.ts";
import { renumbered, SessionNumber } from "./numbering.ts";
import { railPlugin } from "./plugin.ts";

/** Every number in one row: they are read and written together. */
const NumbersTable = railPlugin.table("numbers", {
	version: 1,
	columns: { key: str(), numbers: json(arr(SessionNumber), { version: 1 }) },
	key: ["key"],
});
const KEY = "all";

const NumberStore = railPlugin.local("number-store", {
	version: 1,
	params: {},
	members: {
		all: queries(arr(SessionNumber), { all: obj({}) }),
		/** Numbers the sessions `live`, and frees the numbers of the archived and removed ones. */
		follow: method(obj({ live: arr(SessionId) })),
	},
});

export default defineFacet((host) => {
	serveSelections(host, [RailRows]);

	host.serve(NumberStore, (_params, own) => {
		const table = own.table(NumbersTable);
		const things = own.get(Things, {});
		const stored = (ctx: Parameters<typeof own.tx>[1]) =>
			own.tx(async (tx) => (await tx.get(table, { key: KEY }))?.numbers ?? [], ctx);
		return {
			all: own.queries(
				table,
				{ reads: ["numbers"], map: ({ numbers }) => numbers },
				{ all: (_args: Record<string, never>) => query(NumbersTable) },
			),
			follow: async ({ live }, ctx) => {
				const listed = new Set(live);
				const missing = (await stored(ctx)).map(({ session }) => session).filter((session) => !listed.has(session));
				const still =
					missing.length === 0
						? []
						: (await things.archivedOf({ workspaces: missing }, ctx)).flatMap(({ workspace, archived }) =>
								archived ? [] : [sessionOf(workspace)],
							);
				await own.tx(async (tx) => {
					const before = (await tx.get(table, { key: KEY }))?.numbers ?? [];
					const after = renumbered(before, [...live, ...still]);
					// The numbered ones keep their place, so the same length and ids is the same numbering.
					if (after.length !== before.length || after.some(({ session }, i) => session !== before[i]!.session))
						tx.put(table, { key: KEY, numbers: after });
					return null;
				}, ctx);
				return null;
			},
		};
	});

	host.serve(
		SessionNumbers,
		(_params, _principal, _admitted, own) => {
			const all = own.liveQuery(own.get(NumberStore, {}).all.all, {}, { first: 1 });
			return { numbers: () => own.derive([all], ([page]) => page.rows[0] ?? []) };
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" || principal.kind === "server"
						? allow({ granted: ["read"] as const })
						: deny("rail: not admitted"),
				),
		},
	);

	contribute(host, railPlugin.id("numbering"), (part) => {
		const store = part.get(NumberStore, {});
		part.onLive(async (ctx) => {
			const list = await ctx.get(SelectionList, {
				screen: railPlugin.id("numbering"),
				selection: RailRows.name,
				workspace: PI_WORKSPACE,
			});
			const followed = await list.list.watch(ctx);
			let last: string | undefined;
			let running = false;
			let again = false;
			/** Loads the list whole, then numbers it; a change meanwhile runs it once more. */
			const follow = async () => {
				again = true;
				if (running) return;
				running = true;
				try {
					while (again && ctx.abortSignal?.aborted !== true) {
						again = false;
						while (list.list.value.moreAfter) await list.more(ctx);
						const live = list.list.value.rows
							.filter(({ kind }) => kind === SessionWorkspace.name)
							.map(({ row }) => sessionOf(row as WorkspaceId));
						// Most changes are a session's activity, which numbers nothing.
						if (live.join() === last) continue;
						await store.follow({ live }, ctx);
						last = live.join();
					}
				} catch (error) {
					if (ctx.abortSignal?.aborted !== true) reportError("rail: numbering the sessions failed", error, ctx);
				} finally {
					running = false;
				}
			};
			followed.start(follow);
			try {
				await follow();
				await untilAborted(ctx);
			} finally {
				await followed.stop();
				list.release();
			}
		});
	});
});
