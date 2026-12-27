// Translations and user-facing strings for pasky.compaction.

import { compactionPlugin } from "./plugin.ts";

export const messages = compactionPlugin.messages({
	en: {
		policyTitle: "Compaction policy",
		policyHidden: "Agents here and below use Pi Roam's default compaction thresholds.",
		tickRead: "Read compaction policy",
		tickEdit: "Edit compaction policy",
		rulesHeading: "Model overrides",
		rulesNote:
			"Match models by provider-slug/model (e.g. openai-codex/gpt-6.3-astra), provider UUID/model, or bare model id. Trailing * wildcards are supported. Overrides whose reserveTokens would leave less than 64k active tokens are skipped automatically.",
		defaultsHeading: "Global defaults",
		defaultsNote:
			"Optional overrides for Durable's defaults (reserve 16,384; keep recent 20,000; background 32,768).",
		matchLabel: "Model pattern",
		reserveLabel: "Reserve tokens",
		keepRecentLabel: "Keep recent",
		backgroundLabel: "Background tokens",
		enabledLabel: "Auto-compact",
		addRule: "Add rule",
		removeRule: "Remove rule",
		save: "Save",
		saving: "Saving…",
		saved: "Saved",
		makeTitle: "Override compaction policy here",
		makeSubmit: "Create override",
		emptyMatch: "Every rule needs a model pattern.",
		invalidNumber: "Token counts must be whole numbers 0 or greater.",
	},
});
