// The names of the person's archived sessions, asked once per opening of the menu, and those a query matches.

import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { ArchivedNames, type ArchivedSession } from "./contract.ts";

/** The lowest score listed: a substring. Letters merely in order would match most of a long archive. */
const MATCH_MIN = 50;

export type Names =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly retry: () => void }
	| { readonly kind: "ready"; readonly names: readonly ArchivedSession[] };

export function useArchivedNames(asked: boolean): Names {
	const [attempt, setAttempt] = useState(0);
	const [released, setReleased] = useState(false);
	const hold = useHeld(ArchivedNames, asked && !released ? {} : undefined, []);
	const list = hold.kind === "ready" ? hold.held.plain.list : undefined;
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	const [answer, setAnswer] = useState<{
		readonly attempt: number;
		readonly names: readonly ArchivedSession[] | undefined;
	}>();
	useEffect(() => {
		if (released) setReleased(false);
	}, [released]);
	useEffect(() => {
		if (list === undefined) return;
		let gone = false;
		void run((ctx) => list({}, ctx)).then((result) => {
			if (!gone) setAnswer({ attempt, names: result.kind === "done" ? result.value : undefined });
		});
		return () => {
			gone = true;
		};
	}, [list, attempt]);
	const retry = () => {
		// A hold that failed is asked anew only once let go of.
		if (list === undefined) setReleased(true);
		setAttempt((n) => n + 1);
	};
	if (hold.kind === "failed" || hold.kind === "unavailable") return { kind: "failed", retry };
	if (answer?.attempt !== attempt) return { kind: "loading" };
	return answer.names === undefined ? { kind: "failed", retry } : { kind: "ready", names: answer.names };
}

/** Those of `names` that `query` matches, the best first, the newest archived first among equal ones. */
export function matching(names: readonly ArchivedSession[], query: string) {
	return names
		.map((each) => ({ ...each, score: rankLabel(query, each.name) }))
		.filter(({ name, score }) => name !== "" && score >= MATCH_MIN)
		.sort((a, b) => b.score - a.score);
}
