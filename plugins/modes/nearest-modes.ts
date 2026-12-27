// Hook reading the nearest non-hidden Modes configuration thing at or above a workspace.

import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Access, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { type ModesId, ModesKind, type ModesList } from "./contract.ts";

/** What the nearest Modes thing is read for: its ordered presets list. */
export const READ_MODES = ["modes"] as const;

/** Edit capability on a held Modes thing. */
export type ModesEdit = Access<typeof ModesKind.contract, "edit">;

/** Result of reading the nearest Modes thing at or above a workspace. */
export type NearestModes =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly modes: ModesList;
			readonly thing: ModesId | undefined;
			readonly home: WorkspaceId | undefined;
			readonly edit: ModesEdit | undefined;
	  };

const EMPTY: ModesList = [];
const LOADING: NearestModes = { kind: "loading" };
const NONE: NearestModes = { kind: "ready", modes: EMPTY, thing: undefined, home: undefined, edit: undefined };

/** Read the nearest Modes thing at or above `workspace` (mirrors `useNearestDefaults`). */
export function useNearestModes(workspace: WorkspaceId | undefined): NearestModes {
	const target = workspace ?? PI_WORKSPACE;
	const list = useThings(target, { kind: ModesKind });
	const row =
		workspace !== undefined && list.kind === "ready" ? list.rows.findLast((each) => !each.hidden) : undefined;
	const thing = row === undefined ? undefined : idOf(ModesKind, row);
	const home = row === undefined ? undefined : (row.from ?? workspace);
	const hold = useThing(ModesKind, target, workspace === undefined ? undefined : thing, READ_MODES);
	const modes = hold.kind === "ready" ? hold.held.data.modes : undefined;
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const waiting = hold.kind === "ready" ? undefined : hold;
	const listing = list.kind === "ready" ? undefined : list;

	return useMemo((): NearestModes => {
		if (workspace === undefined) return NONE;
		switch (listing?.kind) {
			case "loading":
				return LOADING;
			case "unavailable":
				return NONE;
			case "failed":
				return listing;
		}
		if (thing === undefined) return NONE;
		if (waiting === undefined) return { kind: "ready", modes: modes ?? EMPTY, thing, home, edit };
		switch (waiting.kind) {
			case "loading":
				return LOADING;
			case "failed":
				return waiting;
			case "unavailable":
				return NONE;
		}
	}, [workspace, listing, thing, home, waiting, modes, edit]);
}
