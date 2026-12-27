// Contract for pasky.modes: the overrideable `Modes` configuration Thing and the `@mode` mention type.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { messages } from "./messages.ts";
import { modesPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Curated subtle accent colors for the composer box and mode pill dot. */
export const MODE_COLORS = ["mint", "blue", "violet", "amber", "rose", "cyan", "emerald", "slate"] as const;

/** Schema for an optional mode color. */
export const ModeColor = oneOf(...MODE_COLORS);

/** Mode accent color name. */
export type ModeColor = Static<typeof ModeColor>;

/** Mode preset name (1-64 characters). */
export const ModeName = str({ min: 1, max: 64 });

/** One named model + thinking mode preset. */
export const ModeEntry = obj({
	name: ModeName,
	model: ModelChoice,
	color: opt(ModeColor),
	/** Included in Ctrl+Space cycling (omitted or true => included; false => picker & subagents only). */
	cycle: opt(bool()),
});

/** One named mode preset (see `ModeEntry`). */
export type ModeEntry = Static<typeof ModeEntry>;

/** Ordered list of mode presets. */
export const ModesList = arr(ModeEntry);

/** Ordered list of mode presets (see `ModesList`). */
export type ModesList = Static<typeof ModesList>;

/**
 * Modes configuration Thing (`pasky.modes.modes`): seeded at Global, overridable at any workspace/project below
 * (`override: true`), readable by both people and session workers/agents.
 */
export const ModesKind = modesPlugin.thing("modes", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { modes: ModesList },
	methods: {
		/** Replace the entire ordered modes list. */
		set: method(obj({ modes: ModesList }), ModesList),
		/** Insert a new mode or update an existing mode with the same name (case-insensitive match). */
		upsert: method(obj({ entry: ModeEntry }), ModesList),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["modes"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "set", "upsert"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ modes: opt(ModesList) }),
	seed: { name: "Modes", input: { modes: [] } },
});

/** Thing ID of a Modes configuration thing. */
export type ModesId = IdOf<typeof ModesKind>;

/** Schema for a Modes thing ID. */
export const ModesId = str<ModesId>();

/** Subject carried by a `@mode` mention chip. */
export const ModeSubject = obj({ name: ModeName });

/** Subject carried by a `@mode` mention chip (see `ModeSubject`). */
export type ModeSubject = Static<typeof ModeSubject>;

/** `@mode` mention type: autocompletes configured modes and expands to `{ provider, model, thinking }`. */
export const ModeMention = defineMentionType(modesPlugin.id("mode"), ModeSubject);
