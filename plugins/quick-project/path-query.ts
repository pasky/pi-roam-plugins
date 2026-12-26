// Pure path query parsing, auto-naming, and formatting helpers for Quick new project.

import {
	appendedPath,
	fromHome,
	isFullPath,
	lastName,
	lastSeparator,
	NAME_MAX,
	pathParts,
	resolvedPath,
} from "@earendil-works/pi-roam/v1";

/**
 * What the typed command menu query asks for:
 * - `empty`: nothing typed yet (show Browse, Home, other machines)
 * - `search`: plain words to search folders below home
 * - `path`: a path whose parent folder's subfolders are listed and which can be picked directly
 * - `waiting`: a home-relative or relative path while the machine's home folder is still loading
 */
export type PathAsk =
	| { readonly kind: "empty" }
	| { readonly kind: "search"; readonly words: string }
	| { readonly kind: "path"; readonly folder: string; readonly prefix: string; readonly path: string }
	| { readonly kind: "waiting" };

const EMPTY: PathAsk = { kind: "empty" };
const WAITING: PathAsk = { kind: "waiting" };

/** Whether `query` looks like a path: full (`/…`, `C:\…`), `~`, or holding a path separator. */
function isPathQuery(query: string): boolean {
	return query === "~" || isFullPath(query) || query.includes("/") || query.includes("\\");
}

/** Whether `query` starts from the machine's home (`~`, `~/…`, `~\…`). */
function isHomeQuery(query: string): boolean {
	return query === "~" || query.startsWith("~/") || query.startsWith("~\\");
}

/** The full folder represented by `upTo` (the query up to and including its last separator), resolved in `home`. */
function typedFolder(upTo: string, home: string): string | undefined {
	if (upTo === "") return home;
	if (isFullPath(upTo)) return resolvedPath(upTo, "");
	return appendedPath(home, isHomeQuery(upTo) ? upTo.slice(2) : upTo);
}

/** Parses `query` against a machine's `home` folder (`undefined` while still loading). */
export function pathAsk(query: string, home: string | undefined): PathAsk {
	const typed = query.trim();
	if (typed === "") return EMPTY;
	if (!isPathQuery(typed)) return { kind: "search", words: typed };
	const full = isFullPath(typed);
	if (!full && home === undefined) return WAITING;
	const within = full ? typed : home!;
	if (typed === "~") return { kind: "path", folder: within, prefix: "", path: within };
	const cut = lastSeparator(typed, within) + 1;
	const folder = typedFolder(typed.slice(0, cut), within);
	const prefix = typed.slice(cut);
	if (folder === undefined) return WAITING;
	const path = prefix === "" ? folder : (appendedPath(folder, prefix) ?? folder);
	return { kind: "path", folder, prefix, path };
}

/** Derives a project name from `folder` (its basename), falling back to `fallback` for root paths. */
export function projectNameFromPath(folder: string, fallback: string): string {
	const base = lastName(folder).trim();
	const chosen = base !== "" ? base : fallback.trim() || "Project";
	return chosen.slice(0, NAME_MAX);
}

/** Formats full folder `folder` as `~` or `~/…` when under `home`, otherwise as-is. */
export function spokenFolder(folder: string, home: string | undefined): string {
	return (home === undefined ? undefined : fromHome(folder, home)) ?? folder;
}

/** Formats full folder `folder` as a query that drills into its subfolders on Tab / Continue. */
export function continuedQuery(folder: string, home: string | undefined): string {
	const said = spokenFolder(folder, home);
	const separator = pathParts(folder)?.rules.system === "windows" ? "\\" : "/";
	return said.endsWith(separator) ? said : `${said}${separator}`;
}
