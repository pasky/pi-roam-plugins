// A manual side agent's first turn waits for its start script, in a real browser. A file of its own, as it outwaits Pi Roam's 10 s.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	callAnswer,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { SideAgentInspect } from "../contract.ts";
import { SideAgentStore } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("waits for a start script longer than Pi Roam's own startup, blocks the tools when it fails, and tries again", async () => {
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
		// The start script goes on until `end` exists, then fails until `fixed` does.
		mkdirSync(join(folder, ".pi"));
		const script = join(folder, ".pi/side-agent-start.sh");
		writeFileSync(
			script,
			`#!/bin/sh\ncd "${root}"\n[ -e fixed ] && exit 0\nuntil [ -e end ] || [ ! -d demo ]; do sleep 0.1; done\necho no-deps\nexit 1\n`,
		);
		chmodSync(script, 0o755);
		// Uncommitted files in a free worktree: passed over, and said beside the project.
		const free = join(root, "demo-agent-worktree-0001");
		git("worktree", "add", "-q", "-b", "side-agent/old", free);
		writeFileSync(join(free, "left.txt"), "");
		await page.open(`/w/${store.pi}/${workspace}?app=pi.coding.app`);
		await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle="ready"]') !== null`);
		await page.browser.click("[data-pasky-side-agent-toggle]");
		await page.browser.wait(`document.querySelector('[data-pasky-side-agent-toggle][data-active="true"]') !== null`);
		await page.browser.type("[data-composer] [contenteditable]", "Compare both parsers please");
		await page.browser.click("[data-composer-send]");
		while ((await agentIds()).length === 0) await new Promise((done) => setTimeout(done, 20));
		assert.deepEqual(await agentIds(), ["compare-both-parsers"]);
		await page.browser.wait(`document.querySelector(".pasky-side-agent-dirty")?.title.includes("⎇1")`);
		const text = () => page.browser.evaluate(`document.querySelector("[data-transcript-scroller]").innerText`);
		// real time: Pi Roam gives a session's startup 10 s, and has no switch for it
		await new Promise((done) => setTimeout(done, 11_000));
		assert.doesNotMatch(String(await text()), /bash|Blocked|pwd/i, "no turn before the start script ended");
		writeFileSync(join(root, "end"), "");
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
		assert.match((await results())[1]!, /demo-agent-worktree-0002/);
	} finally {
		await page.close(context);
		rmSync(root, { recursive: true, force: true });
	}
});
