// User-facing strings for the session summary plugin.

import { sessionSummaryPlugin } from "./plugin.ts";

const en = {
	// Commands
	updateCommand: "Update session summary",
	resetCommand: "Reset session summary",
	statusCommand: "Session summary status…",

	// Command menu status page
	statusHeading: "Session summary",
	actionsHeading: "Actions",
	summaryLabel: "Summary",
	summaryEmpty: "(none yet)",
	modelLabel: "Model",
	modelAuto: "Auto-detect",
	modelNone: "(none available)",
	callsLabel: "LLM calls",
	tokensLabel: "Tokens",
	tokensValue: (input: number, output: number) => `${input} in → ${output} out`,
	costLabel: "Estimated cost",
	costBreakdown: (total: string, input: string, output: string, cacheRead: string, cacheWrite: string) =>
		`${total} (in: ${input}, out: ${output}, cache-r: ${cacheRead}, cache-w: ${cacheWrite})`,
	turnsLabel: "Turns since update",
	manualPauseLabel: "Auto-update",
	manualPauseHint: "Paused because this session was manually renamed",
	errorLabel: "Last error",
	updatingNow: "Updating summary…",
	actionUpdateNow: "Update summary now",
	actionReset: "Reset summary to first message",
	notConnected: "Session summary worker is unavailable.",

	// Preferences & settings section
	prefGroup: "Session summary",
	sectionTitle: "Session summary",
	showWidgetTitle: "Summary bar above composer",
	showWidgetHint: "Shows the dimmed session summary on the left above the chat box, across from Add people.",
	prefOff: "Off",
	prefOn: "On",

	settingsHeading: "Automatic summaries",
	settingsEnabledLabel: "Enable automatic session summaries",
	settingsEnabledDesc: "Updates each session's name with a one-line LLM summary after agent turns.",
	settingsRespectManualLabel: "Respect manual renames",
	settingsRespectManualDesc:
		"Pauses automatic updates for a session if you rename it manually. Run “Update session summary” to resume.",
	settingsModelHeading: "Model",
	settingsProviderLabel: "Provider",
	settingsProviderDesc:
		"Leave blank to auto-detect (prefers openai-codex/gpt-5.6-luna, then cheap nano/mini/flash/haiku models).",
	settingsProviderPlaceholder: "Auto-detect (e.g. openai-codex, radius, anthropic)",
	settingsModelLabel: "Model ID",
	settingsModelDesc: "Explicit model ID to use (or leave blank for auto-detect).",
	settingsModelPlaceholder: "Auto-detect (e.g. gpt-5.6-luna, claude-haiku-4-5)",
	settingsTimingHeading: "Timing & budget",
	settingsDebounceLabel: "Minimum interval",
	settingsDebounceDesc: "Minimum time between automatic LLM summary updates in a session.",
	settingsThresholdLabel: "Full re-summarize threshold",
	settingsThresholdDesc:
		"Conversation token growth before re-summarizing from scratch instead of updating incrementally.",
	settingsMaxTokensLabel: "Max response tokens",
	settingsMaxTokensDesc: "Maximum output tokens requested from the summary model.",
	settingsReadOnlyNote: "Only Pi owners can change global session summary settings.",
	settingsSaveHint: "Press Enter to save changes.",
	debounceOptionSeconds: (seconds: number) => `${seconds}s`,
	debounceOptionMinutes: (minutes: number) => `${minutes}m`,
	thresholdOptionK: (k: number) => `${k}k tokens`,
	maxTokensOption: (tokens: number) => `${tokens} tokens`,

	// Below-composer widget
	widgetWaiting: (model: string) => `Waiting for first turn (${model})`,
	widgetUpdating: "Updating summary…",
	widgetTurnsAgo: (turns: number) => `${turns} turn ago`,
	widgetTurnsAgoPlural: (turns: number) => `${turns} turns ago`,
	widgetNewTurn: "1 new turn",
	widgetNewTurns: (turns: number) => `${turns} new turns`,
	widgetPaused: "manual name",
	widgetErrorPrefix: (err: string) => `err: ${err}`,
	widgetTooltip: "Click to update session summary now",
} as const;

export const messages = sessionSummaryPlugin.messages({ en });
