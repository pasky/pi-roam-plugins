// Web facet: an unseen part of each composer reads its conversation's times and annotates its transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AgentConversation, type EntriesQuery } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	type EntryRecord,
	type LiveState,
	pageHold,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type Annotator, annotate, type Going } from "./annotate.ts";
import { CallDurations, MarginTimestamps } from "./contract.ts";
import { messages } from "./messages.ts";
import { CallDurationsPicker, MarginTimestampsPicker } from "./pickers.tsx";
import { workTimesPlugin } from "./plugin.ts";
import { missingKey, type RowName, TimeBook } from "./time-book.ts";
import "./work-times.css";

const READ_VIEW = ["view"] as const;
const PAGE = 100;
/** When calls were seen to start, kept as sessions are switched. */
const STARTED = new Map<string, number>();

type Where = {
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
	readonly conversation: NonNullable<ComposerButtonProps["where"]["conversation"]>;
};

function WorkTimes({ where: { session, conversation } }: ComposerButtonProps) {
	if (session === undefined || conversation === undefined) return null;
	return <ConversationTimes key={`${session}/${conversation}`} session={session} conversation={conversation} />;
}

function ConversationTimes({ session, conversation }: Where) {
	const hold = useHeld(AgentConversation, { session, conversation }, READ_VIEW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const view = (held?.data.view ?? null) as ConversationView | null;
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const entries = view?.entries;
	const tools = live?.tools;
	const writing = live?.generation?.message?.timestamp;
	const thinking =
		live?.generation?.message?.content.some((part) => part.type === "thinking" && part.thinking.trim() !== "") ??
		false;

	const anchor = useRef<HTMLSpanElement>(null);
	const annotator = useRef<Annotator>(undefined);
	const going = useRef<Going>({ calls: new Set(), round: new Set(), writing: undefined, thinking: false });
	const [book] = useState(() => new TimeBook(STARTED));
	const [asked] = useState(() => new Set<string>());
	const loading = useRef(false);
	/** The calls running when last looked, once looked. */
	const ran = useRef<ReadonlySet<string>>(undefined);
	const { t } = useMessages(messages);
	const words = useEffectEvent(() => ({
		total: t("total"),
		model: t("partModel"),
		tools: t("partTools"),
		other: t("partOther"),
	}));

	/** Asks for the times of rows older than the live window, a page at a time. */
	const onRows = useEffectEvent((rows: readonly RowName[]) => {
		const read = held?.can.read;
		if (read === undefined || entries === undefined || loading.current) return;
		const page = book.missing(rows, asked);
		if (page === undefined) return;
		asked.add(missingKey(page));
		loading.current = true;
		void overlap((ctx) => read.entries({ ...page, limit: PAGE } as EntriesQuery, ctx)).then((answer) => {
			loading.current = false;
			// A failed page leaves its rows without times.
			if (answer.kind === "done") book.add(answer.value.items as readonly EntryRecord[]);
			annotator.current?.refresh();
		});
	});

	useEffect(() => {
		if (anchor.current === null) return;
		const made = annotate(
			anchor.current,
			String(conversation),
			book,
			() => going.current,
			() => words(),
			(rows) => onRows(rows),
		);
		annotator.current = made;
		return () => made.stop();
	}, [conversation, book]);

	useEffect(() => {
		if (entries !== undefined) book.add(entries);
		const calls = new Set<string>();
		for (const tool of tools ?? []) {
			if (tool.status === "pending" || tool.status === "done") continue;
			calls.add(tool.callId);
			// Seen to start: not one already running when the page came.
			if (ran.current !== undefined && !ran.current.has(tool.callId)) book.started(tool.callId, Date.now());
		}
		if (entries !== undefined) ran.current = calls;
		const round = new Set((tools ?? []).map((tool) => tool.callId));
		going.current = { calls, round, writing, thinking };
		annotator.current?.refresh();
	}, [book, entries, tools, writing, thinking]);

	return <span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchor} />;
}

/** Mirrors the preferences onto the root, for the styles. */
function WorkTimesHold() {
	const [durations] = usePreference(CallDurations);
	const [timestamps] = usePreference(MarginTimestamps);
	useLayoutEffect(() => {
		const { dataset } = document.documentElement;
		dataset.paskyCallDurations = durations;
		dataset.paskyMarginTimestamps = timestamps;
		return () => {
			delete dataset.paskyCallDurations;
			delete dataset.paskyMarginTimestamps;
		};
	}, [durations, timestamps]);
	return null;
}

export default defineFacet((_host, self) => {
	pageHold(self, WorkTimesHold);
	composerPart(self, { slot: "below", part: workTimesPlugin.id("times"), component: WorkTimes });
	preferenceView(self, {
		preference: CallDurations,
		title: messages.message("durationsTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("durationsHint"),
		component: CallDurationsPicker,
	});
	preferenceView(self, {
		preference: MarginTimestamps,
		title: messages.message("timestampsTitle"),
		group: messages.message("prefGroup"),
		description: messages.message("timestampsHint"),
		component: MarginTimestampsPicker,
	});
	self.contribute(Translations, messages.translations);
});
