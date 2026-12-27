// Contract for pasky.compaction: the overrideable `Compaction policy` configuration Thing.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { compactionPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** One per-model compaction override rule. */
export const CompactionRule = obj({
	/** Pattern: `provider-slug/model-id`, `provider-uuid/model-id`, or bare `model-id` (optional trailing `*`). */
	match: str({ min: 1, max: 200 }),
	/** Turn automatic threshold/overflow compaction on or off for matching models. */
	enabled: opt(bool()),
	/** Blocking compaction runs above `contextWindow - reserveTokens`. */
	reserveTokens: opt(int({ min: 0 })),
	/** Approximate recent tokens kept verbatim when summarizing. */
	keepRecentTokens: opt(int({ min: 0 })),
	/** Background compaction starts `backgroundTokens` below the blocking threshold (`0` disables it). */
	backgroundTokens: opt(int({ min: 0 })),
});

/** One per-model compaction override rule (see `CompactionRule`). */
export type CompactionRule = Static<typeof CompactionRule>;

/** Full compaction configuration stored on a `CompactionPolicy` thing. */
export const CompactionConfig = obj({
	enabled: opt(bool()),
	reserveTokens: opt(int({ min: 0 })),
	keepRecentTokens: opt(int({ min: 0 })),
	backgroundTokens: opt(int({ min: 0 })),
	rules: arr(CompactionRule),
});

/** Full compaction configuration (see `CompactionConfig`). */
export type CompactionConfig = Static<typeof CompactionConfig>;

/**
 * Default policy seeded at Global: mirrors Pi CLI's 550k reserve on `openai-codex/gpt-6.3-astra`
 * (compact around ~500k on the 1.05M window; automatically skipped if contextWindow is too small).
 */
export const DEFAULT_COMPACTION_CONFIG: CompactionConfig = {
	rules: [
		{
			match: "openai-codex/gpt-6.3-astra",
			reserveTokens: 550_000,
		},
	],
};

/**
 * Compaction policy configuration Thing (`pasky.compaction.policy`): seeded at Global,
 * overridable per workspace/project, readable by people and session workers.
 */
export const CompactionKind = compactionPlugin.thing("policy", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { config: CompactionConfig },
	methods: {
		/** Replace the stored compaction configuration. */
		set: method(obj({ config: CompactionConfig }), CompactionConfig),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["config"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "set"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ config: opt(CompactionConfig) }),
	seed: { name: "Compaction policy", input: { config: DEFAULT_COMPACTION_CONFIG } },
});

/** Thing ID of a Compaction policy thing. */
export type CompactionId = IdOf<typeof CompactionKind>;

/** Schema for a Compaction policy thing ID. */
export const CompactionId = str<CompactionId>();
