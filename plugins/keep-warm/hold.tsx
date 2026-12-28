// The page hold: keeps what the screens of the sessions visited last hold, so a return finds it as a quick one does. Pi
// Roam itself lets go of it 30 s after leaving. Always kept is what the text needs (where the session sits, its main
// conversation, that conversation's feed: the transcript keeps its loaded entries as long as the feed is held); the rest
// of the screen is what the page asked for while it showed (`screen-holds.ts`). A held feed stays live (its `view` is no
// followed member, so reading nothing here doesn't stop it), so a session that goes on working in the background is let
// go of after a while, and held again once it is done.

import { type Contract, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useHost, useLocate, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { KEEP, visit } from "./recent.ts";
import { belongsTo, type ScreenHold, watchHolds } from "./screen-holds.ts";

const NO_READ = [] as const;
const ACTIVITY = ["activity"] as const;

/** How long a session works in the background before its feed is let go of: 3 minutes with Pi Roam's own 30 s after. */
const WORKING_MS = 150_000;

export function KeepWarmHold() {
	const route = useRoute();
	// Only a session's own screen shows its transcript: not its Settings, nor a thing or a person in it.
	const workspace =
		route.kind === "target" && route.target.kind === "workspace" && route.face.kind !== "settings"
			? route.target.workspace
			: undefined;
	const located = useLocate(useMemo(() => workspace && { kind: "workspace", workspace }, [workspace]));
	const here = located.kind === "ready" ? located.path.at(-1) : undefined;
	// The address may move before its answer does.
	const visited = here?.workspace === workspace && here?.kind === SessionWorkspace.name ? here.workspace : undefined;
	const [recent, setRecent] = useState<readonly SessionId[]>([]);
	const screens = useScreens(workspace);
	useEffect(() => {
		if (visited !== undefined) setRecent((before) => visit(before, sessionOf(visited)));
	}, [visited]);
	return recent.map((session) => (
		<KeptSession
			key={session}
			session={session}
			shown={session === visited}
			screen={screens.get(session)}
			onGone={() => setRecent((before) => before.filter((each) => each !== session))}
		/>
	));
}

type Screen = ReadonlyMap<string, ScreenHold>;
const NO_SCREENS: ReadonlyMap<string, Screen> = new Map();
/** More than a screen asks for, by far; past it, its tabs opened many things. */
const MOST = 100;

/** What each session's screen asked for while it was at the page's address (`at`), by session. */
function useScreens(at: string | undefined): ReadonlyMap<string, Screen> {
	const host = useHost();
	const [screens, setScreens] = useState(NO_SCREENS);
	const here = useRef(at);
	useLayoutEffect(() => {
		here.current = at;
	}, [at]);
	// A layout effect: the screens take their holds in effects, which run after.
	useLayoutEffect(() => {
		let noted: (readonly [string, ScreenHold])[] = [];
		const end = watchHolds(host, (hold) => {
			const session = here.current;
			if (session === undefined || !belongsTo(session, hold)) return;
			noted.push([session, hold]);
			if (noted.length > 1) return;
			queueMicrotask(() => {
				const now = noted;
				noted = [];
				setScreens((before) => {
					const after = new Map(before);
					for (const [place, hold] of now) {
						const screen = new Map(after.get(place));
						if (screen.size < MOST || screen.has(hold.id)) screen.set(hold.id, hold);
						// Last in order, so the places asked for longest ago go first.
						after.delete(place);
						after.set(place, screen);
					}
					for (const place of after.keys()) if (after.size > 2 * KEEP) after.delete(place);
					return after;
				});
			});
		});
		return end;
	}, [host]);
	return screens;
}

/** Keeps one of a screen's references, drawing nothing. */
function KeptHold({ hold }: { readonly hold: ScreenHold }) {
	// Cast: the params and members are those the page itself held this contract with.
	useHeld(hold.Type as Contract, hold.params as never, hold.follow as never);
	return null;
}

/**
 * Holds `session`'s screen's first answers, drawing nothing; its feed and the rest of its `screen` not while it goes on
 * working unseen (`shown`: its screen shows). `onGone` once the viewer can't open it (archived).
 */
function KeptSession({
	session,
	shown,
	screen,
	onGone,
}: {
	readonly session: SessionId;
	readonly shown: boolean;
	readonly screen: Screen | undefined;
	readonly onGone: () => void;
}) {
	const located = useLocate(useMemo(() => ({ kind: "workspace", workspace: session }), [session]));
	const answer = useMainConversation(session);
	const workspace = useWorkspace(session, ACTIVITY);
	const working = workspace.kind === "ready" && workspace.held.data.activity.attention === "working";
	const streaming = working && !shown;
	const [paused, setPaused] = useState(false);
	useEffect(() => {
		if (!streaming) return;
		const timer = setTimeout(() => setPaused(true), WORKING_MS);
		return () => {
			clearTimeout(timer);
			setPaused(false);
		};
	}, [streaming]);
	const conversation = answer.kind === "ready" && !paused ? answer.main : undefined;
	useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const gone = located.kind === "unavailable";
	// biome-ignore lint/correctness/useExhaustiveDependencies: told once, when it goes.
	useEffect(() => {
		if (gone) onGone();
	}, [gone]);
	if (paused || gone || screen === undefined) return null;
	return [...screen].map(([id, hold]) => <KeptHold hold={hold} key={id} />);
}
