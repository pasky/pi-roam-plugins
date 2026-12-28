// What the rail tweaks derive from the live projects and sessions, and the page-wide store the rail's rows read it from.

import type { KindName, SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { SessionNumber } from "./numbering.ts";
import { type Rollup, type RollupRow, rollupOf } from "./session-rollup.tsx";

/** What the model reads of a Selection row. */
export type ModelRow = RollupRow & Pick<SelectionRow<WorkspaceId>, "row" | "kind" | "parent">;

/** The live sessions, and each project's rollup over the sessions anywhere below it (`undefined`: it has none). */
export type RailTweaks = {
	readonly sessions: readonly ModelRow[];
	readonly projects: ReadonlyMap<WorkspaceId, { readonly parent: WorkspaceId; readonly rollup: Rollup | undefined }>;
};

const isSession = (kind: KindName) => kind === SessionWorkspace.name;

/** Derives the tweaks from every live project and session. */
export function tweaksOf(rows: readonly ModelRow[]): RailTweaks {
	const projects = new Map(rows.filter((row) => !isSession(row.kind)).map((row) => [row.row, row]));
	const sessions = rows.filter((row) => isSession(row.kind));
	const below = new Map<WorkspaceId, ModelRow[]>();
	for (const session of sessions) {
		// A project inside a project counts its sessions for both.
		for (let at = projects.get(session.parent); at !== undefined; at = projects.get(at.parent)) {
			const list = below.get(at.row);
			if (list === undefined) below.set(at.row, [session]);
			else list.push(session);
		}
	}
	return {
		sessions,
		projects: new Map(
			[...projects].map(([id, { parent }]) => [id, { parent, rollup: rollupOf(below.get(id) ?? []) }]),
		),
	};
}

/** The projects that had sessions in `before` and stand without any in `after`. */
export function emptied(before: RailTweaks, after: RailTweaks): WorkspaceId[] {
	return [...after.projects]
		.filter(([id, { rollup }]) => rollup === undefined && before.projects.get(id)?.rollup !== undefined)
		.map(([id]) => id);
}

/** The style rules moving projects without sessions below the others (static rules make each level a flex column). */
export function emptyLastCss({ projects }: RailTweaks): string {
	const empty = [...projects].filter(([, { rollup }]) => rollup === undefined).map(([id]) => id);
	if (empty.length === 0) return "";
	const items = empty.map((id) => `[data-coding-item=${JSON.stringify(id)}]`).join(",");
	// `!important`: pasky.side-agents writes inline orders where it nests sessions.
	return `[data-coding-places] :is(${items}){order:100000!important}`;
}

/** The style rules drawing each session's number at the left of its row, in the tree and in Pinned. */
export function numbersCss(numbers: readonly SessionNumber[]): string {
	return numbers
		.map(({ session, number }) => {
			const id = JSON.stringify(session);
			return `:is([data-coding-item=${id}]>*,[data-coding-pinned-item=${id}]>*):has(>[data-coding-row])::before{content:"${number}"}`;
		})
		.join("\n");
}

const NONE: RailTweaks = { sessions: [], projects: new Map() };
let current = NONE;
const listeners = new Set<() => void>();

/** The page's one copy of the tweaks: its hold writes it, each row reads its own part. */
export const railStore = {
	read: (): RailTweaks => current,
	write: (next: RailTweaks): void => {
		current = next;
		for (const changed of listeners) changed();
	},
	subscribe: (changed: () => void): (() => void) => {
		listeners.add(changed);
		return () => listeners.delete(changed);
	},
};
