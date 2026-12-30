// The start screen's toggle in a real browser: a manual side agent is named after its message's first words.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { SessionSummaryConfig } from "../../session-summary/contract.ts";
import { SideAgentStore } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("names a manual side agent by its words when no model does", async () => {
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
		await testModelProvider(page.server, { workspace: store.pi, by: page.as, name: "demo" }, context);
		const by = { kind: "person", person: page.as.person } as const;
		const workspace = await store.makeWorkspace(
			{ kind: Project.name as KindName, workspace: store.pi, name: "demo", input: { folder }, by },
			context,
		);

		const agentIds = () =>
			page.server.host.root(async (ctx) => {
				const agents = await ctx.get(SideAgentStore, {});
				return (await agents.agents.active.page({}, 10, ctx)).items.map((record) => record.agentId).sort();
			}, context);
		await page.open(`/w/${store.pi}/${workspace}?app=pi.coding.app`);
		await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle="ready"]') !== null`);
		await page.browser.click("[data-pasky-side-agent-toggle]");
		await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle][data-active="true"]') !== null`);
		await page.browser.type("[data-composer] [contenteditable]", "Fix the login page, it hangs");
		await page.browser.enter();
		while ((await agentIds()).length === 0) await new Promise((done) => setTimeout(done, 20));
		assert.deepEqual(await agentIds(), ["fix-login-page"]);
	} finally {
		await page.close(context);
		rmSync(root, { recursive: true, force: true });
	}
});

it("names a manual side agent with the summary model's answer", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "side-agents-named-")));
	const folder = join(root, "demo");
	mkdirSync(folder);
	execFileSync("git", ["-C", folder, "init", "-q", "-b", "main"]);
	const user = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
	execFileSync("git", ["-C", folder, ...user, "commit", "-q", "--allow-empty", "-m", "initial"]);
	const summary = fileURLToPath(new URL("../../session-summary/", import.meta.url));
	const viewport = { width: 1200, height: 720, phone: false };
	const page = await openPage({ plugins: [ROOT, summary, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	try {
		const store = await thingsStore(page.server.host, context);
		const args = { workspace: store.pi, by: page.as, name: "demo", script: ["`Review Workflow Schedule`"] };
		await testModelProvider(page.server, args, context);
		const by = { kind: "person", person: page.as.person } as const;
		const workspace = await store.makeWorkspace(
			{ kind: Project.name as KindName, workspace: store.pi, name: "demo", input: { folder }, by },
			context,
		);
		await page.server.host.root(async (ctx) => {
			const config = await ctx.get(SessionSummaryConfig, {});
			await withTicks(config, "edit")!.update({ model: "faux-1" }, ctx);
		}, context);
		await page.open(`/w/${store.pi}/${workspace}?app=pi.coding.app`);
		await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle="ready"]') !== null`);
		await page.browser.click("[data-pasky-side-agent-toggle]");
		await page.browser.type("[data-composer] [contenteditable]", "It's weekly workflow time, look at the schedule");
		await page.browser.enter();
		await page.browser.wait(
			`document.querySelector(".pasky-side-agent-id")?.textContent === "review-workflow-schedule"`,
		);
	} finally {
		await page.close(context);
		rmSync(root, { recursive: true, force: true });
	}
});
