// Shared contract for pasky.session-summary: global config on the server, persisted per-session summary state on the
// server, per-session worker control object, and the per-person widget visibility preference.

import {
	bool,
	int,
	method,
	NAME_MAX,
	num,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { sessionSummaryPlugin } from "./plugin.ts";

/** Global settings for automatic session summarization (stored on the server, read by all session workers). */
export const SummarySettings = obj({
	enabled: bool(),
	provider: str({ max: 200 }),
	model: str({ max: 200 }),
	debounceSeconds: int({ min: 0, max: 3600 }),
	maxTokens: int({ min: 16, max: 4096 }),
	resummarizeTokenThreshold: int({ min: 1000, max: 1_000_000 }),
	respectManualRename: bool(),
});

/** Global settings for automatic session summarization. */
export type SummarySettings = Static<typeof SummarySettings>;

/** Partial update to global settings. */
export const SummarySettingsPatch = obj({
	enabled: opt(bool()),
	provider: opt(str({ max: 200 })),
	model: opt(str({ max: 200 })),
	debounceSeconds: opt(int({ min: 0, max: 3600 })),
	maxTokens: opt(int({ min: 16, max: 4096 })),
	resummarizeTokenThreshold: opt(int({ min: 1000, max: 1_000_000 })),
	respectManualRename: opt(bool()),
});

/** Partial update to global settings. */
export type SummarySettingsPatch = Static<typeof SummarySettingsPatch>;

/** Default global settings (matching Pi CLI's pi-session-summary defaults, plus manual-rename protection). */
export const DEFAULT_SUMMARY_SETTINGS: SummarySettings = {
	enabled: true,
	provider: "",
	model: "",
	debounceSeconds: 60,
	maxTokens: 300,
	resummarizeTokenThreshold: 40_000,
	respectManualRename: true,
};

/** Persisted per-session summary state and cumulative LLM usage metrics. */
export const SummaryStatus = obj({
	summary: str(),
	lastSetName: str(),
	model: str(),
	turnsSinceSummary: int({ min: 0 }),
	lastSummaryAt: int({ min: 0 }),
	lastSummaryConvTokens: int({ min: 0 }),
	llmCalls: int({ min: 0 }),
	inputTokens: int({ min: 0 }),
	outputTokens: int({ min: 0 }),
	costInput: num(),
	costOutput: num(),
	costCacheRead: num(),
	costCacheWrite: num(),
	costTotal: num(),
	pausedByManualRename: bool(),
	lastError: str(),
});

/** Persisted per-session summary state. */
export type SummaryStatus = Static<typeof SummaryStatus>;

/** Blank per-session summary state before any summary has run. */
export const EMPTY_SUMMARY_STATUS: SummaryStatus = {
	summary: "",
	lastSetName: "",
	model: "",
	turnsSinceSummary: 0,
	lastSummaryAt: 0,
	lastSummaryConvTokens: 0,
	llmCalls: 0,
	inputTokens: 0,
	outputTokens: 0,
	costInput: 0,
	costOutput: 0,
	costCacheRead: 0,
	costCacheWrite: 0,
	costTotal: 0,
	pausedByManualRename: false,
	lastError: "",
};

/** Optional session rename accompanying a state save. */
export const RenameInstruction = obj({
	name: str({ max: NAME_MAX }),
	/** When set, the server only renames the session if its current name still equals this value. */
	onlyIfMatches: opt(str()),
});

/** Result of saving per-session summary state on the server. */
export const SaveStateResult = obj({
	status: SummaryStatus,
	renamed: bool(),
	currentName: str(),
});

/**
 * Global session-summary configuration served on the Pi server.
 * Workers and signed-in people read `settings`; Pi owners hold the `edit` tick to call `update`.
 */
export const SessionSummaryConfig = sessionSummaryPlugin.remote("config", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { settings: SummarySettings },
	methods: { update: method(SummarySettingsPatch, SummarySettings) },
	ticks: { edit: { gives: ["update"] } },
});

/**
 * Per-session persisted summary state and server-side session rename helper.
 * People with access to `session` may read `status` without waking stopped workers; only the session's own worker
 * (and server) hold the `worker` tick to write state and rename the session.
 */
export const SessionSummaryState = sessionSummaryPlugin.remote("state", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { status: SummaryStatus },
	methods: {
		save: method(obj({ status: SummaryStatus, rename: opt(RenameInstruction) }), SaveStateResult),
		clear: method(obj({ restoreName: opt(str({ max: NAME_MAX })) }), SummaryStatus),
	},
	ticks: { worker: { gives: ["save", "clear"] } },
});

/**
 * Per-session worker control object: surfaces live in-flight state and lets people with `send` force an immediate
 * summary update or reset the summary.
 */
export const SessionSummaryControl = sessionSummaryPlugin.remote("control", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {
		pending: bool(),
		resolvedModel: str(),
		lastError: str(),
	},
	methods: {
		update: method(obj({ force: opt(bool()) }), SummaryStatus),
		reset: method(obj({}), SummaryStatus),
	},
	ticks: { send: { gives: ["update", "reset"] } },
});

/**
 * The summary model, for one short question of the server's; `""` when no model answered. `pasky.side-agents` names
 * tasks with it: its `contract.ts` has a copy of this, as plugins of one repository can't import each other's.
 */
export const SummaryModel = sessionSummaryPlugin.remote("model", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { ask: method(obj({ system: str(), prompt: str() }), str()) },
});

/** On/off toggle for the below-composer status widget. */
export type ToggleMode = "off" | "on";

/** Per-person preference: whether to show the dimmed summary bar on the left above the composer. */
export const ShowSummaryWidget = sessionSummaryPlugin.preference<ToggleMode>("show-widget", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});
