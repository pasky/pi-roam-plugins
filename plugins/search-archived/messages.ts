// Texts people read on the search page.

import { searchArchivedPlugin } from "./plugin.ts";

export const messages = searchArchivedPlugin.messages({
	en: {
		searchMessages: "Search messages…",
		idle: "Search messages in all sessions, archived ones too",
		tooLong: (limit: number) => `Enter up to ${limit} characters.`,
		searching: "Searching…",
		empty: "No matching messages.",
		results: (count: number) => (count === 1 ? "1 result" : `${count} results shown`),
		unavailable: "Message search is unavailable.",
		retry: "Retry",
		session: "Session",
		archived: "Archived",
		archivedSessions: "Archived sessions",
		archivedIn: (place: string) => (place === "" ? "Archived" : `Archived · ${place}`),
		restores: "Restores the session and opens it at this message",
	},
});
