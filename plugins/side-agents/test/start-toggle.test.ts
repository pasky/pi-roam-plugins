// The start screen's toggle in a real browser: a manual side agent is named after its message's first words.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	callAnswer,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { SessionSummaryConfig } from "../../session-summary/contract.ts";
import { SideAgentInspect } from "../contract.ts";
import { SideAgentStore } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("names a manual side agent by its words when no model does, and waits for its whole setup", async () => {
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
			{
				workspace: store.pi,
				by: page.as,
				name: "demo",
				script: [
					callAnswer("bash", { command: "pwd" }),
					"Blocked.",
					callAnswer("bash", { command: "pwd" }),
					"Ran.",
				],
			},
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
				return (await agents.agents.active.page({}, 10, ctx)).items.map((record) => record.agentId).sort();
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
		assert.deepEqual(await agentIds(), ["fix-login-page"]);

		// The next one's start script outlasts Pi's own 10 s of startup, then fails until `fixed` exists.
		mkdirSync(join(folder, ".pi"));
		const script = join(folder, ".pi/side-agent-start.sh");
		writeFileSync(script, `#!/bin/sh\n[ -e "${root}/fixed" ] && exit 0\nsleep 12\necho no-deps\nexit 1\n`);
		chmodSync(script, 0o755);
		// Uncommitted files in a free worktree: passed over, and said beside the project.
		const free = join(root, "demo-agent-worktree-0002");
		git("worktree", "add", "-q", "-b", "side-agent/old", free);
		writeFileSync(join(free, "left.txt"), "");
		await start("Compare both parsers please", () => page.browser.click("[data-composer-send]"), 2);
		assert.deepEqual(await agentIds(), ["compare-both-parsers", "fix-login-page"]);
		await page.browser.wait(`document.querySelector(".pasky-side-agent-dirty")?.title.includes("⎇2")`);
		const text = () => page.browser.evaluate(`document.querySelector("[data-transcript-scroller]").innerText`);
		await new Promise((done) => setTimeout(done, 11_000));
		assert.doesNotMatch(String(await text()), /bash|Blocked|pwd/i, "no turn before the start script ended");
		const said = (answer: string) =>
			page.browser.wait(`document.querySelector("[data-transcript-scroller]").innerText.includes("${answer}")`);
		await said("Blocked.");

		const results = () =>
			page.server.host.root(async (ctx) => {
				const agents = await ctx.get(SideAgentStore, {});
				const record = (await agents.listAll({}, ctx)).find((each) => each.agentId === "compare-both-parsers")!;
				const inspect = await ctx.get(SideAgentInspect, { session: record.session });
				const { events } = await inspect.tail({ entries: 40 }, ctx);
				inspect.release();
				return events.filter((event) => event.kind === "pi.tool-result").map((event) => event.summary);
			}, context);
		assert.match((await results())[0]!, /no-deps/);

		// The next message tries again.
		writeFileSync(join(root, "fixed"), "");
		await page.browser.type("[data-composer] [contenteditable]", "try again");
		await page.browser.enter();
		await said("Ran.");
		assert.match((await results())[1]!, /demo-agent-worktree-0003/);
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
