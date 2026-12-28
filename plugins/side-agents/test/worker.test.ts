// Real server + worker harness integration tests for pasky.side-agents:
// - Verifies clean plugin loading on server + worker with zero registry conflicts or unbound errors.
// - Verifies seeded Global `pasky.side-agents.tools` thing and per-workspace start-screen toggle persistence.
// - Verifies `pasky__side_agents__tools__list` runs cleanly in Code Mode and non-side-agent sessions emit no `<side_agent>` prompt section.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SideAgentDirectory, SideAgentInspect, SideAgentToolsKind } from "../contract.ts";
import { SideAgentStore } from "../server.ts";
import { migrateSwitches } from "../switches.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("loads cleanly without registry conflicts, persists per-workspace toggle, and executes list tool", async () => {
	const principal = await owner(t, context);

	let toolsThingId: string | undefined;
	await t.host.root(
		async (ctx) => {
			// Verify seeded Side agents tools thing at Global.
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SideAgentToolsKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden);
			await watched.stop();
			assert.ok(row !== undefined, "expected seeded Side agents thing at Global");
			const thing = idOf(SideAgentToolsKind, row);
			assert.ok(thing !== undefined);
			toolsThingId = thing;

			// Verify per-workspace toggle persistence via SideAgentDirectory.
			const dir = await ctx.get(SideAgentDirectory, {});
			try {
				const use = withTicks(dir, "use");
				assert.ok(use !== undefined, "owner should have `use` tick on SideAgentDirectory");
				const before = await use.getToggle({ workspace: PI_WORKSPACE }, ctx);
				assert.equal(before.enabled, false);

				const enabled = await use.setToggle({ workspace: PI_WORKSPACE, enabled: true }, ctx);
				assert.equal(enabled.enabled, true);

				const after = await use.getToggle({ workspace: PI_WORKSPACE }, ctx);
				assert.equal(after.enabled, true);

				// Reset back to false.
				await use.setToggle({ workspace: PI_WORKSPACE, enabled: false }, ctx);
			} finally {
				dir.release();
			}
		},
		context,
		{ principal },
	);

	assert.ok(toolsThingId !== undefined);
	await h.held(toolsThingId as Parameters<typeof h.held>[0], () => true, context);

	const listToolName = agentTool(SideAgentToolsKind.name, "list");
	const script = `return await tools.${listToolName}({});`;

	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("All clear.")]),
	]);

	const res = await h.ask("List side agents", context);
	assert.equal(res.status, "done");

	// Strictly zero harness errors (including zero registry_conflict!).
	assert.deepEqual(h.errors, []);

	// Non-side-agent session should NOT emit `<side_agent>` section (prompt-cache clean).
	assert.equal(h.sections().has("side_agent"), false);

	const codemodeResult = h.results().find((r) => r.tool === "codemode");
	assert.ok(codemodeResult !== undefined);
	assert.equal(codemodeResult.isError, false);
	assert.match(codemodeResult.text, /"self":\s*null/);
	assert.match(codemodeResult.text, /"children":\s*\[\]/);
});

it("auto-reports child completion to parent, supports send/status/stop/archive with strict direct-child auth, and manages slot locks", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "side-agents-archive-")));
	const repo = join(root, "demo");
	mkdirSync(repo);
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
	git("init", "-q", "-b", "main");
	git("commit", "-q", "--allow-empty", "-m", "initial");

	try {
		const by = await owner(t, context);
		const { machine, piWs } = await t.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			const m = await until(one.thing, (thing) => thing !== "", ctx);
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			return { machine: m, piWs: pi };
		}, context);

		const tool = (name: "start" | "send" | "status" | "stop" | "list" | "archive") =>
			`tools.${agentTool(SideAgentToolsKind.name, name)}`;

		// What reaches the parent while it works joins that run, a moment later it starts one of its own. The parent's
		// answers are scripted by their number, so the child always waits for the parent to be done with the last thing.
		const parentDone = (last: string) => `
			for (;;) {
				const parent = await ${tool("status")}({ target: "parent" });
				if (parent.state === "idle" && parent.events.at(-1)?.summary.includes(${JSON.stringify(last)})) break;
				await new Promise((done) => setTimeout(done, 20));
			}`;

		// Child step 2 tests child -> parent `status({ target: "parent" })` and `send({ target: "parent", ... })`.
		const childToParentScript = `${parentDone("Sent follow-up.")}
			const parentSt = await ${tool("status")}({ target: "parent" });
			const ping = await ${tool("send")}({ target: "parent", message: "Child ping to parent" });
			${parentDone("Noted the ping.")}
			return { parentEvents: parentSt.events.length, pingSent: ping.sent };`;

		// Dedicated model provider for the child side agent so parent & child scripts never collide.
		const childProvider = await testModelProvider(
			t,
			{
				workspace: piWs,
				by,
				name: "ChildFaux",
				script: [
					callAnswer("codemode", { code: parentDone("Spawned child.") }),
					"Child answer #1",
					callAnswer("codemode", { code: childToParentScript }),
					"Child answer #2",
				],
			},
			context,
		);
		const childModel = { provider: childProvider, model: "faux-1", thinking: "off" };

		// Script 1 on parent: start child (using reserved hint "parent" -> should deduplicate to "parent-2"),
		// verify each unauthorized non-child call is refused independently, and end turn (no polling).
		const startScript = `
			const child = await ${tool("start")}({ description: "hello from parent", branchHint: "parent", model: ${JSON.stringify(childModel)} });
			const refused = {};
			for (const [k, fn] of [
				["send", () => ${tool("send")}({ target: ${JSON.stringify(h.session)}, message: "nope" })],
				["status", () => ${tool("status")}({ target: ${JSON.stringify(h.session)} })],
				["stop", () => ${tool("stop")}({ target: ${JSON.stringify(h.session)} })],
			]) {
				try { await fn(); refused[k] = false; }
				catch (e) { refused[k] = /not a direct child/i.test(String(e.message ?? e)); }
			}
			return { agentId: child.agentId, refused };`;

		// Script 2 on parent: send follow-up to child using its allocated agentId ("parent-2").
		const sendScript = `
			const sent = await ${tool("send")}({ target: "parent-2", message: "follow up from parent" });
			return { sent };`;

		// Script 3 on parent: inspect status (default 3 entries), stop, archive.
		const finishScript = `
			const list = await ${tool("list")}({});
			const kid = list.children[0];
			const st = await ${tool("status")}({ target: kid.agentId });
			const stopped = await ${tool("stop")}({ target: kid.agentId });
			const done = await ${tool("archive")}({ sessions: [kid.session, ${JSON.stringify(h.session)}] });
			return { stCount: st.events.length, stState: st.state, stopped: stopped.stopped, archivedCount: done.archived.length, refusedReason: done.refused[0]?.reason };`;

		const parentProvider = await testModelProvider(
			t,
			{
				workspace: piWs,
				by,
				name: "ParentFaux",
				script: [
					callAnswer("codemode", { code: startScript }),
					"Spawned child.",
					"Noted report #1.",
					callAnswer("codemode", { code: sendScript }),
					"Sent follow-up.",
					"Noted the ping.",
					"Noted report #2.",
					callAnswer("codemode", { code: finishScript }),
					"All finished.",
				],
			},
			context,
		);

		// Create a REAL parent session (full worker with SessionControl + pasky.side-agents).
		const parentSession = await t.host.root(async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: piWs });
			try {
				const made = await withTicks(place, "make")!.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						name: "Parent",
						input: {
							location: { kind: "folder", location: { machine, folder: repo } },
							model: { provider: parentProvider, model: "faux-1", thinking: "off" },
						},
					},
					ctx,
				);
				return sessionOf(made.workspace);
			} finally {
				place.release();
			}
		}, context);

		const sendToParent = async (text: string, reqId: string) => {
			await t.host.root(async (ctx) => {
				const control = await ctx.get(SessionControl, { session: parentSession });
				try {
					await control.send(
						{
							text,
							requestId: reqId,
							author: { kind: "person", person: by.person, name: by.name },
							whenBusy: "followUp",
						},
						ctx,
					);
				} finally {
					control.release();
				}
			}, context);
		};

		const waitForParentEvent = async (predicate: (summary: string) => boolean, label: string) => {
			let lastEvents: unknown = [];
			for (let i = 0; i < 150; i++) {
				const tail = await t.host.root(async (ctx) => {
					const inspect = await ctx.get(SideAgentInspect, { session: parentSession });
					try {
						return await inspect.tail({ entries: 40 }, ctx);
					} finally {
						inspect.release();
					}
				}, context);
				lastEvents = tail.events;
				if (tail.events.some((e) => predicate(e.summary))) {
					return tail.events;
				}
				await new Promise((r) => setTimeout(r, 100));
			}
			throw new Error(`Timed out waiting for ${label}: ${JSON.stringify(lastEvents, null, 2)}`);
		};

		const waitParentIdle = async () => {
			for (let i = 0; i < 150; i++) {
				const tail = await t.host.root(async (ctx) => {
					const inspect = await ctx.get(SideAgentInspect, { session: parentSession });
					try {
						return await inspect.tail({ entries: 1 }, ctx);
					} finally {
						inspect.release();
					}
				}, context);
				if (tail.state === "idle") return;
				await new Promise((r) => setTimeout(r, 50));
			}
			throw new Error("Timed out waiting for parent session to become idle");
		};

		// Turn 1: parent starts child (hint "parent" -> reserved, deduplicates to "parent-2"); child auto-reports "Child answer #1".
		await sendToParent("Step 1: start child", "test-parent-1");
		await waitForParentEvent(
			(s) => s.includes("[side-agent parent-2 · answered") && s.includes("Child answer #1"),
			"Child answer #1 auto-report",
		);
		await waitForParentEvent((s) => s.includes("Noted report #1."), "Turn 1 completion");
		await waitParentIdle();

		// Turn 2: parent calls send({ target: "parent-2", ... }); child inspects parent status, pings parent, and auto-reports "Child answer #2".
		await sendToParent("Step 2: follow up", "test-parent-2");
		await waitForParentEvent((s) => s.includes("Child ping to parent"), "child -> parent send");
		await waitForParentEvent(
			(s) => s.includes("[side-agent parent-2 · answered") && s.includes("Child answer #2"),
			"Child answer #2 auto-report",
		);
		await waitForParentEvent((s) => s.includes("Noted report #2."), "Turn 2 completion");
		await waitParentIdle();

		// Turn 3: parent inspects status (default 3 entries), stops idle child, and archives.
		await sendToParent("Step 3: status and archive", "test-parent-3");
		const events = await waitForParentEvent((s) => s.includes("All finished."), "Turn 3 completion");

		// Verify all 3 unauthorized refusals independently, reserved "parent" slug deduplication, and status/stop/archive outputs.
		const toolResults = events.filter((e) => e.kind === "pi.tool-result");
		assert.ok(toolResults.length >= 3, `expected >= 3 codemode results, got ${toolResults.length}`);
		assert.match(toolResults[0]!.summary, /"agentId":"parent-2"/);
		assert.match(toolResults[0]!.summary, /"refused":\{"send":true,"status":true,"stop":true\}/);
		assert.match(toolResults[2]!.summary, /"stCount":3/);
		assert.match(toolResults[2]!.summary, /"stState":"idle"/);
		assert.match(toolResults[2]!.summary, /"stopped":false/);
		assert.match(toolResults[2]!.summary, /"archivedCount":1/);
		assert.match(toolResults[2]!.summary, /not a side agent this session spawned/);

		// Archiving releases the worktree's lock; the record stays, for a restore.
		const childRecord = () =>
			t.host.root(async (ctx) => {
				const store = await ctx.get(SideAgentStore, {});
				return (await store.listAll({}, ctx)).find((r) => r.parentSession === parentSession)!;
			}, context);
		const childRec = await childRecord();

		assert.equal(childRec.agentId, "parent-2");
		// Also verify `status` default tail size (<= 3 entries) directly via SideAgentInspect on the child once restored.
		const lock = join(childRec.worktreePath, ".pi/active.lock");
		const lockBecomes = async (present: boolean) => {
			for (let i = 0; i < 100 && existsSync(lock) !== present; i++) await new Promise((r) => setTimeout(r, 50));
			assert.equal(existsSync(lock), present);
		};
		await lockBecomes(false);
		assert.equal((await childRecord()).archived, true);

		// Another agent gets the worktree meanwhile: the restored one must end up in one of its own.
		execFileSync("git", ["-C", childRec.worktreePath, "checkout", "-q", "-b", "side-agent/other"]);
		writeFileSync(lock, JSON.stringify({ agentId: "other", session: "other" }));
		await t.host.root(async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: piWs });
			try {
				await withTicks(place, "move")!.archiveWorkspace({ workspace: childRec.session, archived: false }, ctx);
			} finally {
				place.release();
			}
		}, context);
		const childTail = await t.host.root(async (ctx) => {
			const inspect = await ctx.get(SideAgentInspect, { session: childRec.session });
			try {
				return await inspect.tail({}, ctx);
			} finally {
				inspect.release();
			}
		}, context);
		assert.ok(
			childTail.events.length > 0 && childTail.events.length <= 3,
			`expected 1..3 events, got ${childTail.events.length}`,
		);
		let restored = await childRecord();
		for (let i = 0; i < 100 && restored.archived; i++) {
			await new Promise((r) => setTimeout(r, 50));
			restored = await childRecord();
		}
		assert.equal(restored.archived, false);
		assert.ok(restored.worktreePath.endsWith("demo-agent-worktree-0002"), restored.worktreePath);
		assert.equal(JSON.parse(readFileSync(lock, "utf8")).session, "other");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

it("migrates v2 disabled switches to v3 by dropping wait_any and keeping known switches including manage", () => {
	const migrated = migrateSwitches(["wait_any", "start", "manage", "unknown_switch"]);
	assert.deepEqual(migrated, ["start", "manage"]);
});
