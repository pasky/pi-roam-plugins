import { cachePlugin } from "./plugin.ts";

export const messages = cachePlugin.messages({
	en: {
		group: "Prompt cache and notices",
		countdown: "Cache countdown",
		countdownHint: "Show the estimated remaining prompt-cache lifetime above the composer while idle.",
		cacheMisses: "Cache misses",
		cacheMissesHint: "Show significant re-billing of previously sent prompt tokens.",
		cacheWarming: "Cache warming",
		cacheWarmingHint: "Show the cost of observed keep-warm pings. This does not turn warming on or off.",
		compactionCosts: "Compaction costs",
		compactionCostsHint: "Show tokens and estimated cost billed for summarizing context.",
		reasoningDrops: "Dropped reasoning",
		reasoningDropsHint: "Show newly reported losses of replayed thinking blocks or reasoning items.",
		on: "On",
		off: "Off",
		expires: "Prompt cache time remaining",
		implicit: "Approximate Gemini cache lifetime, measured from the end of the response",
	},
});
