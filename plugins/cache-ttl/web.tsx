import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { createPortal, useHeld, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	preferenceView,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useReducer, useRef } from "react";
import { CacheStatus, preferences } from "./contract.ts";
import { useDockMetaSlot } from "./dock-slot.ts";
import { formatRemaining } from "./logic.ts";
import { messages } from "./messages.ts";
import { cachePlugin } from "./plugin.ts";
import "./cache.css";

export default defineFacet((_host, self) => {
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

const NOTICE_MS = 180_000;

function Notices({ where }: ComposerButtonProps) {
	if (where.session === undefined || where.conversation === undefined) return null;
	return <NoticesDock where={where} />;
}

function NoticesDock({ where }: Pick<ComposerButtonProps, "where">) {
	const enabled = {
		cacheMisses: usePreference(preferences.cacheMisses)[0],
		cacheWarming: usePreference(preferences.cacheWarming)[0],
		compactionCosts: usePreference(preferences.compactionCosts)[0],
		reasoningDrops: usePreference(preferences.reasoningDrops)[0],
	};
	const status = useStatus(where, Object.values(enabled).includes("on"));
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const dockSlot = useDockMetaSlot(anchorRef, "cache-notices", 5);
	const now = Date.now();
	const visible = status?.notices.filter(({ kind, at }) => enabled[kind] === "on" && at + NOTICE_MS > now);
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
