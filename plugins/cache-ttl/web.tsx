import { checkValue, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { createPortal, useHeld, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	preferenceView,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ComposerButtonProps,
	composerPart,
	type EntryRendererProps,
	entryRenderer,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useReducer, useRef } from "react";
import { CacheNoticeEntry, CacheStatus, type Notice, NoticeSchema, preferences } from "./contract.ts";
import { useDockMetaSlot } from "./dock-slot.ts";
import { formatRemaining } from "./logic.ts";
import { messages } from "./messages.ts";
import { cachePlugin } from "./plugin.ts";
import "./cache.css";

export default defineFacet((_host, self) => {
	entryRenderer(self, CacheNoticeEntry, CacheNoticeRow);
	composerPart(self, { slot: "below", part: cachePlugin.id("timer"), component: Countdown });
	composerPart(self, { slot: "below", part: cachePlugin.id("notices"), component: Notices });
	for (const name of Object.keys(preferences) as (keyof typeof preferences)[]) {
		const preference = preferences[name];
		preferenceView(self, {
			preference,
			group: messages.message("group"),
			title: messages.message(name),
			description: messages.message(`${name}Hint`),
			component: function Picker(named: PreferenceControlProps) {
				const [value, set] = usePreference(preference);
				const { t } = useMessages(messages);
				return (
					<PreferenceChoice
						{...named}
						data={{ "data-preference-choice": preference.name }}
						value={value}
						onPick={set}
						options={[
							{ value: "on", label: t("on") },
							{ value: "off", label: t("off") },
						]}
					/>
				);
			},
		});
	}
	self.contribute(Translations, messages.translations);
});

function useStatus({ session, conversation }: ComposerButtonProps["where"], enabled: boolean) {
	const params =
		enabled && session !== undefined && conversation !== undefined ? { session, conversation } : undefined;
	const hold = useHeld(CacheStatus, params, []);
	return useWatch(hold.kind === "ready" ? hold.held.can.read?.status : undefined);
}

/** No timer while hidden. Re-read wall time on wake, even after a suspended tab missed ticks. */
function useWake(at: number | undefined) {
	const [, wake] = useReducer((tick: number) => tick + 1, 0);
	useEffect(() => {
		if (at === undefined) return;
		let timer: ReturnType<typeof setTimeout>;
		const schedule = () => {
			const delay = at - Date.now();
			if (delay <= 0) wake();
			else timer = setTimeout(schedule, delay);
		};
		schedule();
		return () => clearTimeout(timer);
	}, [at]);
}

function Countdown({ where }: ComposerButtonProps) {
	if (where.session === undefined || where.conversation === undefined) return null;
	return <CountdownDock where={where} />;
}

function CountdownDock({ where }: Pick<ComposerButtonProps, "where">) {
	const [enabled] = usePreference(preferences.countdown);
	const { t } = useMessages(messages);
	const timer = useStatus(where, enabled === "on")?.countdown;
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const dockSlot = useDockMetaSlot(anchorRef, "cache-ttl", 20);
	const now = Date.now();
	const remaining = (timer?.expires ?? 0) - now;
	const step = remaining > 60_000 ? 30_000 : 1000;
	useWake(remaining > 0 ? now + ((remaining - 1) % step) + 1 : undefined);
	const badge =
		!timer || remaining <= 0 ? null : (
			<span
				className="pasky-cache-ttl"
				data-low={remaining < 60_000}
				title={t(timer.approximate ? "implicit" : "expires")}
			>
				{timer.approximate ? "~" : ""}
				{formatRemaining(remaining)}
			</span>
		);
	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{dockSlot !== null ? (badge === null ? null : createPortal(badge, dockSlot)) : badge}
		</>
	);
}

/** Inline transcript row for cache misses, compaction costs, and dropped reasoning notices. */
export function CacheNoticeRow({ entry }: EntryRendererProps<Notice>) {
	const [cacheMisses] = usePreference(preferences.cacheMisses);
	const [cacheWarming] = usePreference(preferences.cacheWarming);
	const [compactionCosts] = usePreference(preferences.compactionCosts);
	const [reasoningDrops] = usePreference(preferences.reasoningDrops);
	if (checkValue(NoticeSchema, entry.data) !== undefined) return null;
	const enabled = { cacheMisses, cacheWarming, compactionCosts, reasoningDrops };
	if (enabled[entry.data.kind] !== "on") return null;
	return (
		<div className="pasky-cache-inline-notice" data-kind={entry.data.kind} data-pasky-cache-inline-notice="">
			<span>{entry.data.text}</span>
		</div>
	);
}

const NOTICE_MS = 180_000;

function Notices({ where }: ComposerButtonProps) {
	if (where.session === undefined || where.conversation === undefined) return null;
	return <NoticesDock where={where} />;
}

/** Shows in-place keep-warm cost beside the countdown; discrete notices render inline in the chat transcript. */
function NoticesDock({ where }: Pick<ComposerButtonProps, "where">) {
	const [cacheWarming] = usePreference(preferences.cacheWarming);
	const status = useStatus(where, cacheWarming === "on");
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const dockSlot = useDockMetaSlot(anchorRef, "cache-notices", 5);
	const now = Date.now();
	const visible = status?.notices.filter(({ kind, at }) => kind === "cacheWarming" && at + NOTICE_MS > now);
	useWake(visible?.length ? visible[0]!.at + NOTICE_MS : undefined);
	const pills = !visible?.length ? null : (
		<output className="pasky-cache-notices">
			{visible.map(({ kind, text }) => (
				<span key={kind} data-kind={kind} title={text}>
					{text}
				</span>
			))}
		</output>
	);
	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{dockSlot !== null ? (pills === null ? null : createPortal(pills, dockSlot)) : pills}
		</>
	);
}
