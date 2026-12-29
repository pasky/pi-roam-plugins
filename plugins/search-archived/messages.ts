// Texts people read in the menu, on its pages and while a session is restored.

import { searchArchivedPlugin } from "./plugin.ts";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const inSessions = (n: number) => count(n, "session", "sessions");
const matches = (n: number) => count(n, "matching message", "matching messages");

export const messages = searchArchivedPlugin.messages({
	en: {
		searchMessages: "Search messages…",
		idle: "Search messages in all sessions, archived ones too",
		tooLong: (limit: number) => `Enter up to ${limit} characters.`,
		searching: "Searching…",
		empty: "No matching messages. Archived projects aren't searched.",
		found: (hits: number, shown: number, sessions: number, cut: boolean) =>
			!cut
				? `${matches(hits)} in ${inSessions(sessions)}`
				: shown < sessions
					? `Showing ${matches(hits)}, from ${shown} of ${inSessions(sessions)}. Add a word to find the others.`
					: `Showing ${matches(hits)}, from ${inSessions(sessions)}. There may be more: add a word to narrow it down.`,
		unavailable: "Message search is unavailable.",
		retry: "Retry",
		back: "Back",
		session: "Session",
		archived: "Archived",
		archivedSessions: "Archived sessions",
		findArchived: "Archived sessions…",
		findArchivedFor: (query: string) => `All archived sessions named “${query}”`,
		namePlaceholder: "Enter part of a name…",
		names: (shown: number, found: number) =>
			`${shown === found ? "" : `${shown} of `}${count(found, "archived session", "archived sessions")} · pick one to restore and open it`,
		archivedAt: (when: string) => `Archived ${when}`,
		more: "Show more",
		noNames: "No archived session has that name. Those inside archived projects aren't listed.",
		namesFailed: "Archived sessions couldn't be searched.",
		someOf: (shown: number, found: number) => `${shown} of ${found} archived`,
		restore: (name: string) => `Restore: ${name}`,
		restores: "Restores the session and opens it",
		restoring: (name: string) => (name === "" ? "Restoring…" : `Restoring “${name}”…`),
		notRestored: (name: string) => (name === "" ? "Not restored" : `“${name}” wasn't restored`),
		mayNotRestore: "You don't have permission to restore it.",
	},
});
