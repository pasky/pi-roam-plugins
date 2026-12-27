// Read mood markers from the conversation, independent of which transcript rows happen to be visible.

import type { AssistantMessage, EntryRecord } from "@earendil-works/pi-roam/v1/web";

// Read both model tags (bare, bracketed, or inside emphasis) and the CLI's already styled Markdown. Only one emoji may
// occupy the footer, never arbitrary prose or content from an unclosed tag. Allow text-presentation symbols too.
const MARKER = /<mood>([^<>]*)<\/mood>|\*\[([^\]\n<>]*)\]\*/g;
const EMOJI = /^(?:\p{RGI_Emoji}|\p{Extended_Pictographic})$/v;

/** Complete, nonempty markers in document order, including multi-code-point emoji. */
export function* extractMoods(text: string): IterableIterator<string> {
	for (const match of text.matchAll(MARKER)) {
		const emoji = (match[1] ?? match[2]).trim();
		if (EMOJI.test(emoji)) yield emoji;
	}
}

/** The latest complete marker; a partial marker while writing never clears the last one. */
export function latestMoodOf(text: string): string | undefined {
	let latest: string | undefined;
	for (const emoji of extractMoods(text)) latest = emoji;
	return latest;
}

/** The CLI also follows moods in thinking. Neither signatures nor tool arguments are text to scan. */
export function latestMoodForStatus(message: Pick<AssistantMessage, "content">): string | undefined {
	for (let i = message.content.length - 1; i >= 0; i--) {
		const part = message.content[i];
		const text = part.type === "text" ? part.text : part.type === "thinking" && !part.redacted ? part.thinking : "";
		const emoji = latestMoodOf(text);
		if (emoji !== undefined) return emoji;
	}
	return undefined;
}

/** Newest first within the current conversation's committed window. Ignore user input, tools and system examples. */
export function committedMood(entries: readonly Pick<EntryRecord, "model">[]): string | undefined {
	for (let i = entries.length - 1; i >= 0; i--) {
		const messages = entries[i].model;
		if (messages === undefined) continue;
		for (let j = messages.length - 1; j >= 0; j--) {
			const message = messages[j];
			if (message.role !== "assistant") continue;
			const emoji = latestMoodForStatus(message);
			if (emoji !== undefined) return emoji;
		}
	}
	return undefined;
}
