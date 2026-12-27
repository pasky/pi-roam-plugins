// One persisted switch per Mood indicator, defaulting to on before its first edit.

import { bool, defineFacet, keyed, method, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { MoodId, MoodKind, MoodSettings } from "./contract.ts";
import { moodPlugin } from "./plugin.ts";

const Settings = moodPlugin.document("settings", {
	version: 1,
	keyed: true,
	persist: true,
	schema: MoodSettings,
	initial: () => ({ enabled: true }),
	checkpointWhen: () => true,
});

const Store = moodPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		settings: keyed(MoodSettings),
		set: method(obj({ thing: MoodId, enabled: bool() })),
		clear: method(obj({ thing: MoodId })),
	},
});

export default defineFacet((host) => {
	host.serve(Store, (_params, self) => {
		const settings = self.document(Settings);
		return {
			settings,
			set: ({ thing, enabled }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(settings, thing)).enabled = enabled;
					return null;
				}, ctx),
			clear: async ({ thing }, ctx) => {
				await settings.retire(thing, ctx);
				return null;
			},
		};
	});

	thingServer(host, MoodKind, {
		implement: ({ thing, self }) => {
			const store = self.get(Store, {});
			const value = store.settings.at(thing);
			return {
				enabled: () => self.derive([value], ([settings]) => settings.enabled),
				set: ({ enabled }, ctx) => store.set({ thing, enabled }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (!input.enabled) await (await ctx.get(Store, {})).set({ thing, enabled: false }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).clear({ thing }, ctx);
		},
	});
});
