// Texts people read on the search page.

import { searchArchivedPlugin } from "./plugin.ts";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const inSessions = (n: number) => count(n, "session", "sessions");

export const messages = searchArchivedPlugin.messages({
	en: {
		searchMessages: "Search messages…",
		idle: "Search messages in all sessions, archived ones too",
		tooLong: (limit: number) => `Enter up to ${limit} characters.`,
		searching: "Searching…",
		empty: "No matching messages.",
		all: (matches: number, sessions: number) => `${count(matches, "match", "matches")} in ${inSessions(sessions)}`,
		best: (matches: number, shown: number, sessions: number) =>
			`Best ${count(matches, "match", "matches")}, from ${shown === sessions ? "all " : `${shown} of `}${inSessions(sessions)}. There are more: add a word to narrow it down.`,
		unavailable: "Message search is unavailable.",
		retry: "Retry",
		session: "Session",
		archived: "Archived",
		archivedSessions: "Archived sessions",
		archivedIn: (place: string) => (place === "" ? "Archived" : `Archived · ${place}`),
		moreArchived: (hint: string, more: number) => `${hint} · ${more} more archived not shown`,
		restores: "Restores the session and opens it at this message",
	},
});
