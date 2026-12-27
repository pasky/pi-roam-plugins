// The prompt switch lives at Global (overridable below); each composer reads only its own conversation.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	AutoAwesomeIcon,
	type ConversationView,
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
import { useMemo, useState } from "react";
import { MoodKind } from "./contract.ts";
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
	const { t } = useMessages(messages);
	const target = session === undefined || conversation === undefined ? undefined : { session, conversation };
	const hold = useHeld(AgentConversation, target, READ_VIEW);
	// AgentConversation.view carries Durable's ConversationView (with images by reference), null until ready.
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const entries = view?.entries;
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const writing = live?.generation?.message;
	// The feed shares unchanged arrays between deltas. Don't read older messages again on every token.
	const saved = useMemo(() => (entries === undefined ? undefined : committedMood(entries)), [entries]);
	const current = useMemo(() => (writing === undefined ? undefined : latestMoodForStatus(writing)), [writing]);
	const emoji = current ?? saved;
	if (emoji === undefined) return null;
	const label = t("latest", emoji);
	return (
		<span data-pasky-mood="" role="img" title={label} aria-label={label}>
			{emoji}
		</span>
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
