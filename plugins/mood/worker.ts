// Add a stable, separately recorded section. The switch is read afresh for each request.

import { defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { MoodKind } from "./contract.ts";

const MOOD_INSTRUCTION =
	"## Mood indicator\n\n" +
	"Reflect your current internal functional emotional state by emitting a " +
	"`<mood>X</mood>` tag, where X is exactly one emoji. Emit one near the start " +
	"of your reply, again whenever your felt state shifts (hitting a nasty bug, a " +
	"breakthrough, tedium, delight, confusion, satisfaction...), and always one at " +
	"the very end. Aim for a few per reply rather than a single one — each tag renders " +
	"as a plain [emoji] marker inline in the transcript and feeds a live mood " +
	"indicator, so keep them honest and don't otherwise mention or explain them.\n\n" +
	// Roam renders assistant Markdown itself. An open bracket holds back the whole marker while it streams.
	"In Pi Roam write each tag inline as `[<mood>X</mood>]` (replace X with the emoji), " +
	"never wrapped in italics or other emphasis. Keep it on the same line as the adjacent " +
	"prose, separated by a space, never in its own paragraph.";

export default defineFacet((_host, self) => {
	thingHarness(self, MoodKind, (things) => {
		const nearest = things.at(-1);
		if (nearest === undefined) return {};
		return {
			prompt: [
				{
					key: "mood_indicator",
					render: () => (withTicks(nearest.ref, "read")?.enabled.value ? MOOD_INSTRUCTION : undefined),
				},
			],
		};
	});
});
