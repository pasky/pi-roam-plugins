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
} from "@earendil-works/pi-roam/v1/web";
import { preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { type Annotator, annotate, type Going } from "./annotate.ts";
import { CallDurations, MarginTimestamps } from "./contract.ts";
import { messages } from "./messages.ts";
import { CallDurationsPicker, MarginTimestampsPicker } from "./pickers.tsx";
import { workTimesPlugin } from "./plugin.ts";
import { type Missing, missingKey, type RowName, TimeBook } from "./time-book.ts";
import "./work-times.css";

const READ_VIEW = ["view"] as const;
const PAGE = 100;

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
	/** The entry that began the turn going on: kept through its steps, messages sent into it and compactions. */
	const first = live?.run?.first;

	const anchor = useRef<HTMLSpanElement>(null);
	const annotator = useRef<Annotator>(undefined);
	const going = useRef<Going>({ calls: new Set(), writing: undefined, turn: undefined });
	const [book] = useState(() => new TimeBook());
	const [asked] = useState(() => new Set<string>());
	const loading = useRef(false);
	const watched = useRef(false);

	/** Asks for the times of rows older than the live window, a page at a time. */
	const onRows = useEffectEvent((rows: readonly RowName[]) => {
		const read = held?.can.read;
		if (read === undefined || entries === undefined || loading.current) return;
		const start: Missing | undefined =
			first === undefined || book.has(first) ? undefined : { minEntry: first, order: "ascending" };
		const page = start !== undefined && !asked.has(missingKey(start)) ? start : book.missing(rows, asked);
		if (page === undefined) return;
		asked.add(missingKey(page));
		loading.current = true;
		void overlap((ctx) => read.entries({ ...page, limit: PAGE } as EntriesQuery, ctx)).then((answer) => {
			loading.current = false;
			// A failed page leaves its rows without times.
			if (answer.kind === "done") book.add(answer.value.items as readonly EntryRecord[]);
			if (first !== undefined) going.current = { ...going.current, turn: book.since(first) };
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
			// One already running when the page came started at a time unknown: the book has the earliest it can be.
			if (watched.current) book.started(tool.callId, Date.now());
		}
		if (entries !== undefined) watched.current = true;
		going.current = { calls, writing, turn: first === undefined ? undefined : book.since(first) };
		annotator.current?.refresh();
	}, [book, entries, tools, writing, first]);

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
