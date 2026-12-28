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

/** The number drawn beside session `id`'s row. */
const number = (id: WorkspaceId) =>
	`getComputedStyle(document.querySelector('[data-coding-item="${id}"] > *') ?? document.body, "::before").content`;

/** The key codes Chromium names the pressed keys by. */
const KEY_CODES: Readonly<Record<string, number>> = { KeyE: 69, Quote: 222, Digit1: 49, Digit4: 52, Enter: 13 };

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

it("folds a project once its last session is archived, not before, and lets the person open it again", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const { pi, make, archive } = await rows(page);
		const project = await make(Project.name, pi, "Project");
		const first = await make(SessionWorkspace.name, project, "First");
		const second = await make(SessionWorkspace.name, project, "Second");
		const expanded = `document.querySelector('[data-coding-fold="${project}"]')?.ariaExpanded`;
		// At the session archived last, so the address's path holds the project open.
		await page.open(`/w/${pi}/${project}/${second}?app=pi.coding.app`);
		await browser.wait(`${number(first)} === '"1"' && ${number(second)} === '"2"'`);
		await archive(project, first);
		await browser.wait(`document.querySelector('[data-coding-item="${first}"]') === null`);
		assert.equal(await browser.evaluate(expanded), "true");
		await archive(project, second);
		await browser.wait(`${expanded} === "false"`);
		await browser.click(`[data-coding-fold="${project}"]`);
		await browser.wait(`${expanded} === "true"`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("numbers sessions, and gives an archived session's number to the next one", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const { pi, make, archive } = await rows(page);
		const project = await make(Project.name, pi, "Project");
		const first = await make(SessionWorkspace.name, project, "First");
		const second = await make(SessionWorkspace.name, project, "Second");
		await page.open(`/w/${pi}/${project}?app=pi.coding.app`);
		await browser.wait(`${number(first)} === '"1"' && ${number(second)} === '"2"'`);
		await archive(project, first);
		await browser.wait(`document.querySelector('[data-coding-item="${first}"]') === null`);
		const third = await make(SessionWorkspace.name, project, "Third");
		await browser.wait(`${number(third)} === '"1"' && ${number(second)} === '"2"'`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("jumps from the composer by the chord and a number, unfolds the project and scrolls to the row", async () => {
	const page = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser } = page;
		const { pi, make } = await rows(page);
		const global = await make(SessionWorkspace.name, pi, "Global session");
		const long = await make(Project.name, pi, "Long");
		for (let i = 2; i <= 40; i++) await make(SessionWorkspace.name, long, `Session ${i}`);
		const last = await make(Project.name, pi, "Zulu");
		const target = await make(SessionWorkspace.name, last, "Target");
		const key = async (key: string, code: string, modifiers = 0, text?: string) => {
			await browser.call("Input.dispatchKeyEvent", {
				type: text === undefined ? "rawKeyDown" : "keyDown",
				key,
				code,
				modifiers,
				windowsVirtualKeyCode: KEY_CODES[code],
				...(text === undefined ? {} : { text }),
			});
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers });
		};
		const awaiting = `document.documentElement.hasAttribute("data-pasky-rail-jumping")`;
		const chord = async () => {
			await key("e", "KeyE", 2);
			await key('"', "Quote", 8, '"');
			await browser.wait(awaiting);
		};
		const inView = `(() => {
			const row = document.querySelector('[data-coding-row="${target}"]');
			if (row === null) return false;
			const { top, bottom, left } = row.getBoundingClientRect();
			return row.contains(document.elementFromPoint(left + 5, (top + bottom) / 2)) || row === document.elementFromPoint(left + 5, (top + bottom) / 2);
		})()`;

		await page.open(`/w/${pi}/${long}?app=pi.coding.app`);
		await browser.wait(`${number(global)} === '"1"'`);
		// Folded by hand, which arriving at a session inside leaves so.
		for (const expanded of [false, true]) {
			await browser.wait(`document.querySelector('[data-coding-fold="${last}"]').ariaExpanded === "${expanded}"`);
			await browser.evaluate(`document.querySelector('[data-coding-fold="${last}"]').click()`);
		}
		await browser.wait(`document.querySelector('[data-coding-fold="${last}"]').ariaExpanded === "false"`);
		await browser.evaluate(`document.querySelector('[data-coding-row="${global}"]').scrollIntoView()`);
		await browser.click("[data-composer] [contenteditable], [data-composer] textarea");
		await chord();
		await key("4", "Digit4", 0, "4");
		await key("1", "Digit1", 0, "1");
		await browser.wait(`location.pathname.includes("${target}")`);
		await browser.wait(inView);
		assert.equal(await browser.evaluate(awaiting), false);

		// 10 to 19 start with 1 too: it waits for Enter.
		await chord();
		await key("1", "Digit1", 0, "1");
		assert.equal(await browser.evaluate(awaiting), true);
		await key("Enter", "Enter", 0, "\r");
		await browser.wait(`location.pathname.includes("${global}")`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
