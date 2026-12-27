// Server facet for pasky.modes: stores each Modes configuration thing's ordered mode presets.

import { defineFacet, eq, json, method, obj, queries, query } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModeEntry, ModesId, ModesKind, ModesList } from "./contract.ts";
import { sanitizeModes, upsertMode } from "./logic.ts";
import { modesPlugin } from "./plugin.ts";

/** Table storing each Modes configuration thing's presets. */
const Rows = modesPlugin.table("modes", {
	version: 1,
	columns: {
		modesThing: ModesId,
		modes: json(ModesList, { version: 1 }),
	},
	key: ["modesThing"],
});

/** Local store for Modes configuration things (server-internal). */
const ModesStore = modesPlugin.local("modes-store", {
	version: 1,
	params: {},
	members: {
		modes: queries(ModesList, { ofThing: obj({ modesThing: ModesId }) }),
		set: method(obj({ modesThing: ModesId, modes: ModesList }), ModesList),
		upsert: method(obj({ modesThing: ModesId, entry: ModeEntry }), ModesList),
		remove: method(obj({ modesThing: ModesId })),
	},
});

const EMPTY_MODES: ModesList = [];

export default defineFacet((host) => {
	host.serve(ModesStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			modes: self.queries(
				rows,
				{ map: ({ modes }) => modes },
				{
					ofThing: ({ modesThing }: { modesThing: ModesId }) =>
						query(Rows).where((row) => eq(row.modesThing, modesThing)),
				},
			),
			set: ({ modesThing, modes }, ctx) =>
				self.tx(async (tx) => {
					tx.check(() => ctx.abortSignal?.throwIfAborted());
					const clean = sanitizeModes(modes);
					tx.put(rows, { modesThing, modes: clean });
					return clean;
				}, ctx),
			upsert: ({ modesThing, entry }, ctx) =>
				self.tx(async (tx) => {
					tx.check(() => ctx.abortSignal?.throwIfAborted());
					const current = (await tx.get(rows, { modesThing }))?.modes ?? EMPTY_MODES;
					const next = sanitizeModes(upsertMode(current, entry));
					tx.put(rows, { modesThing, modes: next });
					return next;
				}, ctx),
			remove: ({ modesThing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { modesThing });
					return null;
				}, ctx),
		};
	});

	thingServer(host, ModesKind, {
		implement: ({ thing: modesThing, self }) => {
			const store = self.get(ModesStore, {});
			return {
				modes: () => {
					const row = self.liveQuery(store.modes.ofThing, { modesThing }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? EMPTY_MODES);
				},
				set: ({ modes }, ctx) => store.set({ modesThing, modes }, ctx),
				upsert: ({ entry }, ctx) => store.upsert({ modesThing, entry }, ctx),
			};
		},
		making: async ({ thing: modesThing, input }, ctx) => {
			const store = await ctx.get(ModesStore, {});
			await store.set({ modesThing, modes: input.modes ?? EMPTY_MODES }, ctx);
		},
		deleted: async (modesThing, ctx) => {
			const store = await ctx.get(ModesStore, {});
			await store.remove({ modesThing }, ctx);
		},
	});
});
