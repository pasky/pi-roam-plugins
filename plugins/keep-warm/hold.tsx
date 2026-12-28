// The page hold: holds what a session's screen needs before it can draw text (where the session sits, its main
// conversation, that conversation's feed) for the sessions visited last. Pi Roam itself lets go of these 30 s after
// leaving. The transcript keeps its loaded entries for as long as the feed is held, so it draws them on return. A held feed
// stays live (its `view` is no followed member, so reading nothing here doesn't stop it), so a session that goes on
// working in the background is let go of after a while, and held again once it is done.

import { type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useLocate, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState } from "react";
import { visit } from "./recent.ts";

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
	useEffect(() => {
		if (visited !== undefined) setRecent((before) => visit(before, sessionOf(visited)));
	}, [visited]);
	return recent.map((session) => (
		<KeptSession
			key={session}
			session={session}
			shown={session === visited}
			onGone={() => setRecent((before) => before.filter((each) => each !== session))}
		/>
	));
}

/**
 * Holds `session`'s screen's first answers, drawing nothing; its feed not while it goes on working unseen (`shown`:
 * its screen shows). `onGone` once the viewer can't open it (archived).
 */
function KeptSession({
	session,
	shown,
	onGone,
}: {
	readonly session: SessionId;
	readonly shown: boolean;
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
	return null;
}
