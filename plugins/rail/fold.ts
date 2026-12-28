// Folds projects in the sidebar as a person does, by their row's own fold button: Pi Roam offers plugins no other way.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";

/** Folds the open ones of `projects`; each stays folded until the person opens it or starts a session in it. */
export function foldProjects(projects: readonly WorkspaceId[]): void {
	if (projects.length === 0) return;
	const buttons = projects.map((id) => `[data-coding-fold=${JSON.stringify(id)}][aria-expanded="true"]`).join(",");
	// Inner projects first: folding an outer one takes their rows away.
	for (const button of [...document.querySelectorAll<HTMLElement>(buttons)].reverse()) button.click();
}
