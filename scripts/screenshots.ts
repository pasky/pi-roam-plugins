// Takes the README's screenshots of the real app: every plugin of this repository, on a test server with made-up
// projects and sessions. Run with `npm run screenshots` (Node 26, a Chromium); writes `docs/*.png`.

import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	idOf,
	type KindName,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ModesKind } from "../plugins/modes/contract.ts";
import { SideAgentStore } from "../plugins/side-agents/server.ts";

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const PLUGINS = [
	"cache-ttl",
	"inline-calls",
	"keyboard-flow",
	"modes",
	"mono-prose",
	"mood",
	"quiet-work",
	"rail",
	"side-agents",
].map((name) => path(`plugins/${name}/`));
const VIEWPORT = { width: 1200, height: 720, phone: false };

const ANSWER = `## Slicer profile is in

The bracket now prints **without supports**: I rotated it 45° and split the hook into its own part.

- **Print time:** 3h 10m → **1h 52m**
- **Filament:** 41 g → **29 g**
- **Weak spot:** the hook's root, so it gets \`4\` perimeters instead of \`2\`

Two side agents are still at it: one compares PETG with PLA, the other redraws the cable channel. Say *lgtm merge* when you like it. [<mood>😌</mood>]`;

type Attention = "none" | "working" | "failed";

it("takes the screenshots", async () => {
	const page = await openPage(
		{ plugins: [...PLUGINS, TEST_MODEL_PROVIDER], as: owner, viewport: VIEWPORT, colorScheme: "dark" },
		context,
	);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: as, script: [ANSWER], name: "demo" },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const make = (kind: KindName, workspace: WorkspaceId, name: string) =>
			store.makeWorkspace(
				{ kind, workspace, name, input: kind === Project.name ? { folder: tmpdir() } : { model }, by },
				context,
			);
		const session = async (project: WorkspaceId, name: string, attention: Attention, hoursAgo: number) => {
			const row = await make(SessionWorkspace.name, project, name);
			const touchedAt = (Date.now() - hoursAgo * 3_600_000) as EpochMs;
			await store.setFacts({ row, kind: SessionWorkspace.name, attention, touchedAt }, context);
			return row;
		};
		const sideAgent = (project: WorkspaceId, row: WorkspaceId, parent: WorkspaceId, slot: number, agentId: string) =>
			server.host.root(async (root) => {
				const agents = await root.get(SideAgentStore, {});
				await agents.putAgent(
					{
						record: {
							session: sessionOf(row),
							agentId,
							parentSession: sessionOf(parent),
							parentAgentId: null,
							depth: 1,
							workspace: project,
							machine: "none" as MachineId,
							repoRoot: "/r",
							parentRepo: "/r",
							parentBranch: "",
							worktreePath: `/r-agent-worktree-000${slot}`,
							branch: `side-agent/${agentId}`,
							archived: false,
							createdAt: Date.now() as EpochMs,
						},
					},
					root,
				);
			}, context);

		await server.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: store.pi, kind: ModesKind.name, from: "" });
				const [row] = (await until(list.list, (value) => value.rows.length > 0, ctx)).rows;
				const modes = await ctx.get(ModesKind.contract, { workspace: store.pi, thing: idOf(ModesKind, row!)! });
				const thinking = { ...model, model: ids.model("faux-thinking") };
				await withTicks(modes, "edit")!.set(
					{
						modes: [
							{ name: "smart", model, color: "mint" },
							{ name: "deep", model: { ...thinking, thinking: "high" }, color: "blue" },
							{ name: "research", model: { ...thinking, thinking: "low" }, color: "amber" },
						],
					},
					ctx,
				);
			},
			context,
			{ principal: as },
		);

		const prints = await make(Project.name, store.pi, "3d-prints");
		const main = await session(prints, "Shelf bracket, no supports", "none", 0);
		const petg = await session(prints, "2 of 5 tests done", "working", 0);
		const channel = await session(prints, "checking fit", "working", 0);
		await sideAgent(prints, petg, main, 1, "petg-or-pla");
		await sideAgent(prints, channel, main, 2, "cable-channel");
		const roam = await make(Project.name, store.pi, "pi-roam-plugins");
		await session(roam, "Jump to session by number", "none", 2);
		const flaky = await session(roam, "Popup flickers on Safari", "none", 1);
		const safari = await session(roam, "bisecting", "failed", 1);
		await sideAgent(roam, safari, flaky, 1, "safari-flicker");
		const money = await make(Project.name, store.pi, "money");
		await session(money, "Sort 2026 invoices for the tax return", "none", 5);
		const health = await make(Project.name, store.pi, "health");
		await session(health, "Chart sleep against coffee", "none", 26);

		await server.host.root(
			async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: main, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: main, thing: idOf(AgentKind, row!)! });
				const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
				const feed = await ctx.get(AgentConversation, { session: sessionOf(main), conversation });
				const parts = ["can we print the shelf bracket without supports? try a few ideas in parallel"];
				await withTicks(feed, "send")!.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx);
			},
			context,
			{ principal: as },
		);

		/** Saves `box` of the viewport (all of it by default) at twice its size. */
		const shoot = async (name: string, box = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }) => {
			await new Promise((done) => setTimeout(done, 1500));
			const clip = { ...box, scale: 2 };
			const { data } = (await browser.call("Page.captureScreenshot", { format: "png", clip })) as { data: string };
			await writeFile(path(`docs/${name}.png`), Buffer.from(data, "base64"));
		};
		await page.open(`/w/${store.pi}/${prints}/${main}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
		await browser.wait(`document.querySelectorAll("[data-pasky-side-agent-host]").length >= 3`);
		await browser.click(`[data-coding-fold="${roam}"]`);
		await browser.wait(`document.querySelectorAll("[data-pasky-side-agent-host]").length >= 5`);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 750, y: 520 });
		await shoot("session");
		await shoot("sidebar", { x: 0, y: 72, width: 303, height: 365 });
		await page.open(`/w/${store.pi}/${prints}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-composer]") !== null`);
		await browser.evaluate(
			`[...document.querySelectorAll("button")].find((button) => button.textContent.includes("Side agent")).click()`,
		);
		await browser.click("[data-pasky-mode-trigger]");
		await browser.wait(`document.querySelector("[data-pasky-mode-popup]") !== null`);
		await shoot("start", { x: 304, y: 100, width: 896, height: 365 });
	} finally {
		await page.close(context);
	}
});
