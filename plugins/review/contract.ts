import { described, method, nul, obj, opt, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { reviewPlugin } from "./plugin.ts";

/** Same options for the command and direct tool. */
export const ReviewArgs = obj({
	since: opt(described(str({ max: 512 }), "Git ref (default HEAD~1) or range A..B / A...B. Committed changes only.")),
	mode: opt(
		described(str({ max: 64 }), "Reviewer mode; override automatic cross-lab selection only on explicit request."),
	),
	prompt: opt(described(str({ max: 8000 }), "Extra focus appended to the standard review request.")),
});

/** Review request passed to the worker. */
export type ReviewArgs = Static<typeof ReviewArgs>;

/** Admit a background review for the conversation the person is looking at, never a later selection. */
export const ReviewControl = reviewPlugin.remote("control", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { start: method(ReviewArgs, nul()) },
	ticks: { send: { gives: ["start"] } },
});

/** Strings used by the command page and the optional composer completion. */
export const messages = reviewPlugin.messages({
	en: {
		title: "Review changes…",
		usage: "[-mode name] [ref or range] [extra focus]",
		start: (range: string, mode: string) => `Review ${range} · ${mode}`,
		auto: "automatic reviewer",
		background: "Run in the background and report here",
		modeMissing: "Enter a name after -mode",
		commands: "Review",
		hint: "Ask the agent to call review (Cmd+K for a background review)",
		insert: "Use the review tool to review committed changes. ",
	},
});
