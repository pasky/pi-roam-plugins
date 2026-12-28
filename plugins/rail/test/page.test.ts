// The rail in the real app: what the plugin's rules by row id and its project look do to the rail Pi Roam draws. A full
// page, as they depend on the rail's own markup.

import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type KindName,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const HOUR = 60 * 60 * 1000;

/** The names of the rail's project rows, top to bottom as drawn. */
const PROJECTS = `JSON.stringify([...document.querySelectorAll('[data-coding-item-of="place"]')]
	.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
	.map((item) => item.querySelector('[data-coding-row-name]').textContent))`;

/** Makes places and sessions on the page's server, and sets what a session's row says. */
async function rows({ server, as }: OpenedPage) {
	const store = await thingsStore(server.host, context);
	const by = { kind: "person", person: as.person } as const;
	return {
		pi: store.pi,
		make: (kind: KindName, workspace: WorkspaceId, name: string) =>
			store.makeWorkspace(
				{ kind, workspace, name, input: kind === Project.name ? { folder: tmpdir() } : {}, by },
				context,
			),
		archive: (parent: WorkspaceId, workspace: WorkspaceId) =>
			store.setArchived({ parent, workspace, archived: true }, context),
		says: (row: WorkspaceId, attention: "none" | "working" | "failed", hoursAgo: number) =>
			store.setFacts(
				{ row, kind: SessionWorkspace.name, attention, touchedAt: (Date.now() - hoursAgo * HOUR) as EpochMs },
				context,
			),
	};
}

it("sorts empty projects last, and says a project's sessions' state on its row only while it is folded", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const { pi, make, says } = await rows(page);
		await make(Project.name, pi, "Alpha");
		const beta = await make(Project.name, pi, "Beta");
		const old = await make(SessionWorkspace.name, beta, "Old");
		const recent = await make(SessionWorkspace.name, beta, "Recent");
		await says(old, "none", 9);
		await says(recent, "none", 3.5);
		const row = `document.querySelector('[data-coding-item="${beta}"]')`;
		const shown = `${row}.querySelector('[data-pasky-rail-project]')?.checkVisibility()`;

		await page.open(`/w/${pi}?app=pi.coding.app`);
		await browser.wait(`${PROJECTS} === '["Beta","Alpha"]'`);
		await browser.wait(`${row}.querySelector('[data-pasky-rail-project]')?.textContent === "3h" && ${shown}`);
		await says(old, "failed", 9);
		await browser.wait(`${row}.querySelector('[data-session-mark="failed"]') !== null && ${shown}`);
		await says(recent, "working", 3);
		await browser.wait(`${row}.querySelector('[data-session-mark="working"]') !== null && ${shown}`);

		await browser.click(`[data-coding-fold="${beta}"]`);
		await browser.wait(`document.querySelector('[data-coding-item="${old}"]') !== null && ${shown} === false`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("numbers sessions, jumps to a typed number, and gives an archived session's number to the next one", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const { pi, make, archive } = await rows(page);
		const project = await make(Project.name, pi, "Project");
		const first = await make(SessionWorkspace.name, project, "First");
		const second = await make(SessionWorkspace.name, project, "Second");
		const number = (id: WorkspaceId) =>
			`getComputedStyle(document.querySelector('[data-coding-item="${id}"] > *') ?? document.body, "::before").content`;

		await page.open(`/w/${pi}/${project}?app=pi.coding.app`);
		await browser.wait(`${number(first)} === '"1"' && ${number(second)} === '"2"'`);

		const press = (type: string) =>
			browser.call("Input.dispatchKeyEvent", {
				type,
				modifiers: 2,
				key: "e",
				code: "KeyE",
				windowsVirtualKeyCode: 69,
			});
		await press("rawKeyDown");
		await press("keyUp");
		await browser.wait(`document.querySelectorAll('[role="option"]').length === 2`);
		await browser.call("Input.insertText", { text: "2" });
		await browser.wait(`location.pathname.includes(${JSON.stringify(second)})`);
		await browser.wait(`document.querySelector('[role="option"]') === null`);

		await archive(project, first);
		await browser.wait(`document.querySelector('[data-coding-item="${first}"]') === null`);
		const third = await make(SessionWorkspace.name, project, "Third");
		await browser.wait(`${number(third)} === '"1"' && ${number(second)} === '"2"'`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
