// The page hold: holds what a session's screen needs before it can draw text (where the session sits, its main
// conversation, that conversation's feed) for the sessions visited last. Pi Roam itself lets go of these 30 s after
// leaving. The transcript keeps its loaded entries for as long as the feed is held, so it draws them on return. A held feed
// stays live (its `view` is no followed member, so reading nothing here doesn't stop it): a session working in the
// background goes on sending its text to the page.

import { type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useLocate } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState } from "react";
import { visit } from "./recent.ts";

const NO_READ = [] as const;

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
			onGone={() => setRecent((before) => before.filter((each) => each !== session))}
		/>
	));
}

/** Holds `session`'s screen's first answers, drawing nothing; `onGone` once the viewer can't open it (archived). */
function KeptSession({ session, onGone }: { readonly session: SessionId; readonly onGone: () => void }) {
	const located = useLocate(useMemo(() => ({ kind: "workspace", workspace: session }), [session]));
	const answer = useMainConversation(session);
	const conversation = answer.kind === "ready" ? answer.main : undefined;
	useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const gone = located.kind === "unavailable";
	// biome-ignore lint/correctness/useExhaustiveDependencies: told once, when it goes.
	useEffect(() => {
		if (gone) onGone();
	}, [gone]);
	return null;
}
