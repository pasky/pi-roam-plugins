// Where the keyboard goes in the real app: a click on the transcript to the prompt, text copied from a terminal back to
// the terminal.

import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("sends a click on the transcript to the prompt, and copying or typing in a terminal back to it", async () => {
	const folder = realpathSync(mkdtempSync(join(tmpdir(), "keyboard-focus-")));
	const viewport = { width: 1400, height: 800, phone: false };
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	const { browser } = page;
	try {
		const store = await thingsStore(page.server.host, context);
		const args = { workspace: store.pi, by: page.as, name: "demo", script: ["First answer."] };
		await testModelProvider(page.server, args, context);
		const by = { kind: "person", person: page.as.person } as const;
		const workspace = await store.makeWorkspace(
			{ kind: Project.name as KindName, workspace: store.pi, name: "demo", input: { folder }, by },
			context,
		);
		await page.open(`/w/${store.pi}/${workspace}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-composer] [contenteditable]") !== null`);
		await browser.type("[data-composer] [contenteditable]", "hello");
		await browser.enter();
		await browser.wait(`document.querySelector("[data-transcript-answer]")?.innerText.includes("First answer.")`);

		const press = async (type: string, x: number, y: number) =>
			browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
		const inPrompt = `document.activeElement?.closest("[data-composer]") != null`;
		const inTerminal = `document.activeElement?.matches("[data-terminal-input]") === true`;

		await browser.evaluate(`document.activeElement.blur()`);
		const answer = await browser.box("[data-transcript-answer]");
		await press("mousePressed", answer.x + answer.width - 20, answer.y + 10);
		await press("mouseReleased", answer.x + answer.width - 20, answer.y + 10);
		await browser.wait(inPrompt);

		await browser.click("[data-command-menu-button]");
		await browser.wait(`document.activeElement?.tagName === "INPUT"`);
		await browser.call("Input.insertText", { text: "New terminal" });
		await browser.wait(`document.querySelector('[data-command-row="New terminal"]') !== null`);
		await browser.enter();
		await browser.wait(`document.querySelector("[data-terminal-input]") !== null`);
		const body = `document.querySelector("[data-terminal-input]").closest("[data-pane-body]")`;
		await browser.wait(`/[$#%>]\\s*$/m.test(${body}.innerText)`);
		const box = JSON.parse(String(await browser.evaluate(`JSON.stringify(${body}.getBoundingClientRect())`)));
		// A known first line: what a person's shell greets with may leave it blank.
		await press("mousePressed", box.x + 300, box.y + box.height / 2);
		await press("mouseReleased", box.x + 300, box.y + box.height / 2);
		await browser.wait(inTerminal);
		await browser.call("Input.insertText", { text: "clear; echo copy_$((40+2))_copy_copy_copy_copy" });
		await browser.enter();
		await browser.wait(`${body}.innerText.trimStart().startsWith("copy_42")`);
		const select = async () => {
			await press("mousePressed", box.x + 22, box.y + 18);
			await press("mouseMoved", box.x + 80, box.y + 19);
			await press("mouseMoved", box.x + 200, box.y + 20);
			await press("mouseReleased", box.x + 200, box.y + 20);
			await browser.wait(`getSelection().isCollapsed === false && document.activeElement === ${body}`);
		};
		await select();
		await browser.evaluate(
			`window.copied = undefined; document.addEventListener("copy", (event) => { window.copied = event.clipboardData.getData("text/plain"); }, { once: true })`,
		);
		await browser.evaluate(`document.execCommand("copy")`);
		await browser.wait(inTerminal);
		assert.match(String(await browser.evaluate("window.copied")), /copy/);

		await select();
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", text: "z" });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ" });
		await browser.wait(inTerminal);
		await browser.wait(`/z\\s*$/m.test(${body}.innerText)`);
	} finally {
		await page.close(context);
		rmSync(folder, { recursive: true, force: true });
	}
});
