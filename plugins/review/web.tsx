import { defineFacet, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Command,
	command,
	ErrorLine,
	SearchIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	composerPart,
	type TextSourceProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { messages, type ReviewArgs, ReviewControl } from "./contract.ts";
import { reviewPlugin } from "./plugin.ts";
import { parseReviewArgs, reviewRange } from "./review.ts";

const Review: Command = { id: reviewPlugin.id("changes"), title: messages.message("title"), icon: SearchIcon };
const NO_READ = [] as const;

function Composer({ where: { session, conversation } }: ComposerButtonProps) {
	return session && conversation ? <Bridge session={session} conversation={conversation} /> : null;
}

function Bridge({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	const agent = useMainConversation(session);
	const main = agent.kind === "ready" && agent.main === conversation;
	const hold = useHeld(ReviewControl, main ? { session, conversation } : undefined, NO_READ);
	const send = hold.kind === "ready" ? hold.held.can.send : undefined;
	const action = useAction(send);
	const [error, setError] = useState<string | undefined>(undefined);
	useCommand(
		Review,
		send
			? () => ({
					page: (
						<ReviewPage
							start={(args) => {
								setError(undefined);
								return action
									.overlap((ctx) => send.start(args, ctx))
									.then((result) => {
										if (result.kind === "failed") setError(result.error);
									});
							}}
						/>
					),
				})
			: undefined,
	);
	return error === undefined ? null : <ErrorLine text={error} />;
}

// Like Compact context…, use the command menu's field; picking the row immediately dismisses the menu.
function ReviewPage({ start }: { start: (args: ReviewArgs) => Promise<unknown> }) {
	const { t } = useMessages(messages);
	const args = parseReviewArgs(useCommandMenuQuery());
	return (
		<CommandGroup title={messages.message("usage")}>
			<CommandItem
				icon={SearchIcon}
				disabled={!args}
				title={args ? t("start", reviewRange(args.since), args.mode ?? t("auto")) : t("modeMissing")}
				hint={args?.prompt || t("background")}
				onPick={() => args && start(args)}
			/>
		</CommandGroup>
	);
}

// Slash rewrites belong to pi.prompt. A completion can insert editable text, not intercept a send.
function ReviewSuggestion(props: TextSourceProps) {
	return props.where.session ? (
		<SessionSuggestion {...props} session={props.where.session} />
	) : (
		<NoSuggestion {...props} />
	);
}

function NoSuggestion({ query, report }: TextSourceProps) {
	useEffect(() => report({ query, items: [], done: true }), [query, report]);
	return null;
}

function SessionSuggestion({ query, where, report, session }: TextSourceProps & { session: SessionId }) {
	const agent = useMainConversation(session);
	const main = agent.kind === "ready" && agent.main === where.conversation;
	const { t } = useMessages(messages);
	const hint = t("hint");
	const insert = t("insert");
	useEffect(() => {
		const score = rankLabel(query, "review");
		const items = main && score > 0 ? [{ key: "review", label: "review", hint, insert, score }] : [];
		report({ query, items, done: agent.kind !== "loading" });
	}, [query, report, main, agent.kind, hint, insert]);
	return null;
}

export default defineFacet((_host, self) => {
	command(self, Review);
	composerPart(self, { slot: "below", part: reviewPlugin.id("bridge"), component: Composer });
	composerPart(self, {
		slot: "suggestions",
		part: reviewPlugin.id("suggestion"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commands"), source: ReviewSuggestion },
	});
	self.contribute(Translations, messages.translations);
});
