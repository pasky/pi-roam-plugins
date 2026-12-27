// The prompt switch lives at Global (overridable below); each composer reads only its own conversation.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	AutoAwesomeIcon,
	type ConversationView,
	createPortal,
	ErrorLine,
	type LiveState,
	type MakeProps,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useRef, useState } from "react";
import { MoodKind } from "./contract.ts";
import { useDockMetaSlot } from "./dock-slot.ts";
import { messages } from "./messages.ts";
import { committedMood, latestMoodForStatus } from "./mood.ts";
import { moodPlugin } from "./plugin.ts";
import "./mood.css";

const READ_SWITCH = ["enabled"] as const;
const READ_VIEW = ["view"] as const;

function MoodMake({ onState, prefill, blocked }: MakeProps<{ enabled: boolean }>) {
	const { t } = useMessages(messages);
	const [enabled, set] = useState(prefill?.enabled ?? true);
	useMakeState(onState, () => ({ kind: "ready", input: { enabled } }), [enabled]);
	return (
		<RowList>
			<SwitchRow label={t("label")} description={t("hint")} checked={enabled} disabled={blocked} onChange={set} />
		</RowList>
	);
}

function MoodSettings({ held, readOnly }: ThingSettingsProps<typeof MoodKind, typeof READ_SWITCH>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = readOnly ? undefined : held.can.edit;
	return (
		<RowList>
			<SwitchRow
				label={t("label")}
				description={t("hint")}
				checked={held.data.enabled}
				disabled={action.pending}
				onChange={edit === undefined ? undefined : (enabled) => action.run((ctx) => edit.set({ enabled }, ctx))}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</RowList>
	);
}

function MoodFooter({ where: { session, conversation } }: ComposerButtonProps) {
	if (session === undefined || conversation === undefined) return null;
	return <MoodDockBadge conversation={conversation} session={session} />;
}

function MoodDockBadge({
	session,
	conversation,
}: {
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
	readonly conversation: NonNullable<ComposerButtonProps["where"]["conversation"]>;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(AgentConversation, { session, conversation }, READ_VIEW);
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const dockSlot = useDockMetaSlot(anchorRef, "mood", 10);
	// AgentConversation.view carries Durable's ConversationView (with images by reference), null until ready.
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const entries = view?.entries;
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const writing = live?.generation?.message;
	// The feed shares unchanged arrays between deltas. Don't read older messages again on every token.
	const saved = useMemo(() => (entries === undefined ? undefined : committedMood(entries)), [entries]);
	const current = useMemo(() => (writing === undefined ? undefined : latestMoodForStatus(writing)), [writing]);
	const emoji = current ?? saved;
	const label = emoji === undefined ? undefined : t("latest", emoji);
	const badge =
		emoji === undefined ? null : (
			<span data-pasky-mood="" role="img" title={label} aria-label={label}>
				{emoji}
			</span>
		);
	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{dockSlot !== null ? (badge === null ? null : createPortal(badge, dockSlot)) : badge}
		</>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, MoodKind, {
		title: messages.message("title"),
		icon: AutoAwesomeIcon,
		configuration: true,
		views: [],
		make: { component: MoodMake },
		settings: { component: MoodSettings, read: READ_SWITCH },
		hiddenLine: messages.message("hidden"),
	});
	composerPart(self, { slot: "below", part: moodPlugin.id("latest"), component: MoodFooter });
	self.contribute(Translations, messages.translations);
});
