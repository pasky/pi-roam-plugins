// Server facet for pasky.compaction: stores each Compaction policy thing's configuration.

import { defineFacet, eq, json, method, obj, queries, query } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CompactionConfig, CompactionId, CompactionKind, DEFAULT_COMPACTION_CONFIG } from "./contract.ts";
import { sanitizeConfig } from "./logic.ts";
import { compactionPlugin } from "./plugin.ts";

/** Table storing each Compaction policy thing's configuration. */
const Rows = compactionPlugin.table("policy", {
	version: 1,
	columns: {
		policyThing: CompactionId,
		config: json(CompactionConfig, { version: 1 }),
	},
	key: ["policyThing"],
});

/** Local store for Compaction policy things (server-internal). */
const CompactionStore = compactionPlugin.local("policy-store", {
	version: 1,
	params: {},
	members: {
		config: queries(CompactionConfig, { ofThing: obj({ policyThing: CompactionId }) }),
		set: method(obj({ policyThing: CompactionId, config: CompactionConfig }), CompactionConfig),
		remove: method(obj({ policyThing: CompactionId })),
	},
});

const EMPTY_CONFIG: CompactionConfig = { rules: [] };

export default defineFacet((host) => {
	host.serve(CompactionStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			config: self.queries(
				rows,
				{ map: ({ config }) => config },
				{
					ofThing: ({ policyThing }: { policyThing: CompactionId }) =>
						query(Rows).where((row) => eq(row.policyThing, policyThing)),
				},
			),
			set: ({ policyThing, config }, ctx) =>
				self.tx(async (tx) => {
					tx.check(() => ctx.abortSignal?.throwIfAborted());
					const clean = sanitizeConfig(config);
					tx.put(rows, { policyThing, config: clean });
					return clean;
				}, ctx),
			remove: ({ policyThing }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { policyThing });
					return null;
				}, ctx),
		};
	});

	thingServer(host, CompactionKind, {
		implement: ({ thing: policyThing, self }) => {
			const store = self.get(CompactionStore, {});
			return {
				config: () => {
					const row = self.liveQuery(store.config.ofThing, { policyThing }, { first: 1 });
					return self.derive([row], ([{ rows: found }]) => found[0] ?? EMPTY_CONFIG);
				},
				set: ({ config }, ctx) => store.set({ policyThing, config }, ctx),
			};
		},
		making: async ({ thing: policyThing, input }, ctx) => {
			const store = await ctx.get(CompactionStore, {});
			await store.set({ policyThing, config: input.config ?? DEFAULT_COMPACTION_CONFIG }, ctx);
		},
		deleted: async (policyThing, ctx) => {
			const store = await ctx.get(CompactionStore, {});
			await store.remove({ policyThing }, ctx);
		},
	});
});
