// What a session's screen holds, noted as the page asks for it. Pi Roam lets go of all of it 30 s after leaving, and its
// parts (the composer, the model picker, other plugins' rows) come from many contracts, so a list written here would go
// stale. There is no API that tells: the page host's own `hold` is wrapped, to look on only. Should that stop working,
// the text is still kept (`hold.tsx`).

import type { Contract } from "@earendil-works/pi-roam/v1";

/** One reference the page held: its contract, params, and the members followed from the start. */
export type ScreenHold = {
	readonly id: string;
	readonly Type: Contract;
	readonly params: Readonly<Record<string, unknown>>;
	readonly follow: readonly string[];
};

type Hold = (Type: Contract, params: object, context: unknown, options?: { readonly follow?: unknown }) => unknown;

/** Params that name a place, a thing in it or a setting: a board's cursors, a file, a folder or a page of a list aren't. */
const PLAIN = new Set([
	"agents",
	"conversation",
	"from",
	"key",
	"kind",
	"machine",
	"provider",
	"session",
	"thing",
	"workspace",
]);

/** Holding these says that the person is looking at the session now. */
const BEING_THERE = new Set(["pi.sessions.presence", "pi.sessions.here", "pi.harness.shown-things"]);

/** Whether `hold` belongs to session `session`'s screen, or to no place at all (a model provider, a preference). */
export function belongsTo(session: string, { Type, params }: Pick<ScreenHold, "Type" | "params">): boolean {
	if (BEING_THERE.has(Type.name) || !Object.keys(params).every((name) => PLAIN.has(name))) return false;
	return [params.session, params.workspace].every((place) => place === undefined || place === session);
}

/** Tells `noted` each reference `host` is asked to hold; the returned function ends it. */
export function watchHolds(host: object, noted: (hold: ScreenHold) => void): () => void {
	const holder = host as { hold: Hold };
	const own = Object.getOwnPropertyDescriptor(holder, "hold");
	const plain = holder.hold;
	const watched: Hold = function (this: unknown, Type, params, context, options) {
		const held = Reflect.apply(plain, holder, [Type, params, context, options]);
		noted({
			id: `${Type.name} ${JSON.stringify(params)}`,
			Type,
			params: params as ScreenHold["params"],
			follow: Array.isArray(options?.follow) ? options.follow : [],
		});
		return held;
	};
	if (!Reflect.set(holder, "hold", watched)) return () => {};
	return () => {
		// Wrapped again by another since: left to it, it only looks on.
		if (holder.hold !== watched) return;
		if (own === undefined) delete (holder as { hold?: Hold }).hold;
		else Object.defineProperty(holder, "hold", own);
	};
}
