// The start screen's toggle in a real browser: a manual side agent is named after its message's first words.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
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
import { SideAgentStore } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("names a manual side agent after the first three words, sent by Enter or the Send button", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "side-agents-toggle-")));
	const folder = join(root, "demo");
	mkdirSync(folder);
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
	git("init", "-q", "-b", "main");
	git("commit", "-q", "--allow-empty", "-m", "initial");

	const page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: { width: 1200, height: 720, phone: false } },
		context,
	);
	try {
		const store = await thingsStore(page.server.host, context);
		await testModelProvider(
			page.server,
			{ workspace: store.pi, by: page.as, name: "demo", script: ["Done.", "Done."] },
			context,
		);
		const by = { kind: "person", person: page.as.person } as const;
		const workspace = await store.makeWorkspace(
			{ kind: Project.name as KindName, workspace: store.pi, name: "demo", input: { folder }, by },
			context,
		);

		const agentIds = () =>
			page.server.host.root(async (ctx) => {
				const agents = await ctx.get(SideAgentStore, {});
				return (await agents.agents.all.page({}, 10, ctx)).items.map((record) => record.agentId).sort();
			}, context);
		const start = async (message: string, send: () => Promise<unknown>, count: number) => {
			await page.open(`/w/${store.pi}/${workspace}?app=pi.coding.app`);
			await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle="ready"]') !== null`);
			if (count === 1) await page.browser.click("[data-pasky-side-agent-toggle]");
			await page.browser.wait(
				`document.querySelector('[data-pasky-side-agent-toggle][data-active="true"]') !== null`,
			);
			await page.browser.type("[data-composer] [contenteditable]", message);
			await send();
			const deadline = Date.now() + 30_000;
			while ((await agentIds()).length < count && Date.now() < deadline)
				await new Promise((done) => setTimeout(done, 200));
		};

		await start("Fix the login page, it hangs", () => page.browser.enter(), 1);
		assert.deepEqual(await agentIds(), ["fix-the-login"]);
		await start("Compare both parsers please", () => page.browser.click("[data-composer-send]"), 2);
		assert.deepEqual(await agentIds(), ["compare-both-parsers", "fix-the-login"]);
	} finally {
		await page.close(context);
		rmSync(root, { recursive: true, force: true });
	}
});
