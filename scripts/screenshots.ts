// Takes the README's screenshots of the real app: this repository's plugins on a test server, with made-up projects
// and sessions and a scripted model. Run with `npm run screenshots` (Node 26, a Chromium); writes `docs/*.png`.
// `SHOTS=chips,mood` takes only those.
//
// To add one, copy a `shot(...)` and add its plugin to `PLUGINS`. Then look at the picture: a scene can pass and still
// be cropped wrong. A README card is `card(y)` of the `NARROW` window: all of one size and scale. Subagents
// run the script from its start, so spawn them with `tools: []`.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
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
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type OpenedPage,
	openPage,
	owner,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { CompactionKind } from "../plugins/compaction/contract.ts";
import { ModesKind } from "../plugins/modes/contract.ts";
import {
	EMPTY_SUMMARY_STATUS,
	SessionSummaryConfig,
	SessionSummaryState,
} from "../plugins/session-summary/contract.ts";
import { SideAgentStore } from "../plugins/side-agents/server.ts";
import { COLD, DEMO_PROVIDER, writeDemoProvider } from "./demo-provider.ts";

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const PLUGINS = [
	"archived-subagents",
	"auto-open-things",
	"cache-ttl",
	"chip-copy",
	"compaction",
	"inline-calls",
	"keyboard-flow",
	"modes",
	"mono-prose",
	"mood",
	"quick-project",
	"quiet-work",
	"rail",
	"session-summary",
	"side-agents",
	"work-times",
].map((name) => path(`plugins/${name}/`));
const VIEWPORT = { width: 1200, height: 720, phone: false };
/** A README card's picture: a phone-wide window shown nearly 1:1 at half the README's width, all of one height. */
const CARD = { width: 460, height: 320 };
const NARROW = { width: CARD.width, height: 720, phone: false };
const card = (y: number, x = 0): Box => ({ x, y, ...CARD });
const ONLY = process.env.SHOTS?.split(",");

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
type Attention = "none" | "working" | "failed";

let page: OpenedPage;
let store: Awaited<ReturnType<typeof thingsStore>>;
let home: string;

before(async () => {
	await writeDemoProvider();
	home = join(tmpdir(), "demo");
	await rm(home, { recursive: true, force: true });
	page = await openPage(
		{ plugins: PLUGINS, shipped: [DEMO_PROVIDER], as: owner, viewport: VIEWPORT, colorScheme: "dark" },
		context,
	);
	store = await thingsStore(page.server.host, context);
	// Summaries are written below, not asked of the scripted model.
	await page.server.host.root(async (ctx) => {
		const config = await ctx.get(SessionSummaryConfig, {});
		await withTicks(config, "edit")!.update({ enabled: false }, ctx);
	}, context);
});
after(() => page?.close(context));

const by = () => ({ kind: "person", person: page.as.person }) as const;

/** A model that answers with `script`, and the modes made of it. */
async function scripted(script: readonly string[]) {
	const args = { workspace: store.pi, by: page.as, script, name: "demo" };
	const provider = await testModelProvider(page.server, args, context);
	const opus = { provider, model: ids.model("claude-opus-5-6"), thinking: "low" } as const;
	const astra = { provider, model: ids.model("gpt-6.3-astra"), thinking: "high" } as const;
	await page.server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: store.pi, kind: ModesKind.name, from: "" });
			const [row] = (await until(list.list, (value) => value.rows.length > 0, ctx)).rows;
			const modes = await ctx.get(ModesKind.contract, { workspace: store.pi, thing: idOf(ModesKind, row!)! });
			await withTicks(modes, "edit")!.set(
				{
					modes: [
						{ name: "smart", model: opus, color: "mint" },
						{ name: "deep", model: astra, color: "blue" },
						{ name: "best", model: { ...opus, thinking: "high" }, color: "violet" },
					],
				},
				ctx,
			);
		},
		context,
		{ principal: page.as },
	);
	return opus;
}

type Model = { readonly provider: ProviderId; readonly model: ReturnType<typeof ids.model>; readonly thinking: "low" };

async function project(name: string): Promise<WorkspaceId> {
	const folder = join(home, name);
	await mkdir(folder, { recursive: true });
	return store.makeWorkspace(
		{ kind: Project.name as KindName, workspace: store.pi, name, input: { folder }, by: by() },
		context,
	);
}

async function session(
	workspace: WorkspaceId,
	name: string,
	model: Model,
	facts?: { readonly attention: Attention; readonly hoursAgo: number },
): Promise<WorkspaceId> {
	const input = { model };
	const row = await store.makeWorkspace({ kind: SessionWorkspace.name, workspace, name, input, by: by() }, context);
	if (facts !== undefined) {
		const touchedAt = (Date.now() - facts.hoursAgo * 3_600_000) as EpochMs;
		await store.setFacts({ row, kind: SessionWorkspace.name, attention: facts.attention, touchedAt }, context);
	}
	return row;
}

/** Marks session `row` as side agent `agentId` of `parent`, in worktree `slot`. */
function sideAgent(workspace: WorkspaceId, row: WorkspaceId, parent: WorkspaceId, slot: number, agentId: string) {
	return page.server.host.root(async (root) => {
		const agents = await root.get(SideAgentStore, {});
		await agents.putAgent(
			{
				record: {
					session: sessionOf(row),
					agentId,
					parentSession: sessionOf(parent),
					parentAgentId: null,
					depth: 1,
					workspace,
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
}

/** Sends `text` to session `workspace`'s agent. */
async function say(workspace: WorkspaceId, text: string) {
	await page.server.host.root(
		async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
			const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
			const feed = await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation });
			await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		},
		context,
		{ principal: page.as },
	);
}

const summarize = (workspace: WorkspaceId, summary: string) =>
	page.server.host.root(async (ctx) => {
		const state = await ctx.get(SessionSummaryState, { session: sessionOf(workspace) });
		const status = { ...EMPTY_SUMMARY_STATUS, summary, model: "gpt-6-luna" };
		await withTicks(state, "worker")!.save({ status }, ctx);
	}, context);

const visit = (...places: readonly WorkspaceId[]) =>
	page.open(`/w/${[store.pi, ...places].join("/")}?app=pi.coding.app`);

/** Waits until an answer containing `text` shows. */
const answered = (text: string) =>
	page.browser.wait(
		`[...document.querySelectorAll("[data-transcript-answer]")].some((answer) => answer.textContent.includes(${JSON.stringify(text)}))`,
	);

/** Saves `box` of the viewport (all of it by default) at twice its size, once what moves has come to rest. */
async function shoot(name: string, box: Box = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height }) {
	await new Promise((done) => setTimeout(done, 1500));
	// A frame, or a dark picture has no edge on a dark page.
	await page.browser.evaluate(`(() => {
		document.querySelector("#shot-frame")?.remove();
		const frame = Object.assign(document.createElement("div"), { id: "shot-frame" });
		frame.style.cssText = "position:fixed;box-sizing:border-box;pointer-events:none;z-index:2147483647;border:1px solid #4a515b;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px";
		document.documentElement.append(frame);
	})()`);
	const clip = { ...box, scale: 2 };
	const { data } = (await page.browser.call("Page.captureScreenshot", { format: "png", clip })) as { data: string };
	await writeFile(path(`docs/${name}.png`), Buffer.from(data, "base64"));
}

const mouse = (type: string, x: number, y: number) =>
	page.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "none" });

function shot(name: string, viewport: typeof VIEWPORT, take: () => Promise<void>) {
	it(name, { skip: ONLY !== undefined && !ONLY.includes(name) }, async () => {
		await page.browser.size(viewport);
		await take();
	});
}

shot("session", VIEWPORT, async () => {
	const model = await scripted([
		`## Slicer profile is in

The bracket now prints **without supports**: I rotated it 45° and split the hook into its own part.

- **Print time:** 3h 10m → **1h 52m**
- **Filament:** 41 g → **29 g**
- **Weak spot:** the hook's root, so it gets \`4\` perimeters instead of \`2\`

Two side agents are still at it: one compares PETG with PLA, the other redraws the cable channel. Say *lgtm merge* when you like it. [<mood>😌</mood>]`,
	]);
	const prints = await project("3d-prints");
	const main = await session(prints, "Shelf bracket, no supports", model);
	const petg = await session(prints, "2 of 5 tests done", model, { attention: "working", hoursAgo: 0 });
	const channel = await session(prints, "checking fit", model, { attention: "working", hoursAgo: 0 });
	await sideAgent(prints, petg, main, 1, "petg-or-pla");
	await sideAgent(prints, channel, main, 2, "cable-channel");
	const roam = await project("pi-roam-plugins");
	await session(roam, "Jump to session by number", model, { attention: "none", hoursAgo: 2.1 });
	const flaky = await session(roam, "Popup flickers on Safari", model, { attention: "none", hoursAgo: 1.1 });
	const safari = await session(roam, "bisecting", model, { attention: "failed", hoursAgo: 1.1 });
	await sideAgent(roam, safari, flaky, 1, "safari-flicker");
	await session(await project("money"), "Sort invoices", model, { attention: "none", hoursAgo: 5.1 });
	await session(await project("health"), "Sleep against coffee", model, { attention: "none", hoursAgo: 26 });

	await say(main, "can we print the shelf bracket without supports? try a few ideas in parallel");
	await summarize(main, "Bracket prints without supports, 1h 52m; two side agents testing material and cable channel");
	await visit(prints, main);
	await answered("Slicer profile");
	await page.browser.click(`[data-coding-fold="${roam}"]`);
	await page.browser.wait(`document.querySelectorAll("[data-pasky-side-agent-host]").length >= 5`);
	await mouse("mouseMoved", 750, 520);
	await shoot("session");
	await shoot("sidebar", card(72));

	await page.browser.size(NARROW);
	await summarize(main, "Bracket prints without supports in 1h 52m");
	await shoot("summary", card(400));

	await visit(prints);
	await page.browser.wait(`document.querySelector("[data-pasky-mode-trigger]") !== null`);
	await page.browser.evaluate(
		`[...document.querySelectorAll("button")].find((button) => button.textContent.includes("Side agent")).click()`,
	);
	const pickMode = async () => {
		await page.browser.click("[data-pasky-mode-trigger]");
		await page.browser.wait(`document.querySelector("[data-pasky-mode-popup]") !== null`);
	};
	await pickMode();
	await page.browser.evaluate(
		`[...document.querySelectorAll("[data-pasky-mode-popup] button")].find((button) => button.textContent.includes("deep")).click()`,
	);
	await page.browser.wait(`document.querySelector("[data-pasky-mode-popup]") === null`);
	await page.browser.type("[data-composer] [contenteditable]", "print the hook lying flat instead, compare strength");
	await shoot("side-agent", card(112));
	await pickMode();
	await shoot("modes", card(112));
});

shot("calls", { ...VIEWPORT, width: 1134 }, async () => {
	const model = await scripted([
		callAnswer("bash", {
			command: "printf 'retries = 1\\ntimeout = 30\\nbackoff = \"none\"\\n' > sync.toml && cat sync.toml",
		}),
		callAnswer("edit", {
			path: "sync.toml",
			edits: [{ oldText: 'backoff = "none"', newText: 'backoff = "jitter"' }],
		}),
		"Retries now back off with **jitter**, so ten clients no longer hit the server in the same second.",
	]);
	const place = await project("sync");
	const main = await session(place, "Fix the retry storm", model);
	await say(main, "the sync clients retry all at once, pls fix");
	await visit(place, main);
	await answered("jitter");
	await shoot("calls", { x: 304, y: 100, width: 830, height: 440 });
});

/** Sets the detail level of the transcript for everyone looking: 4 shows each call as a row of its own. */
const detail = (value: 1 | 2 | 3 | 4) =>
	page.server.host.root(
		async (ctx) => {
			const preference = await ctx.get(MyPreferences, { key: "pi.transcript.detail" });
			await preference.set({ version: 1, value }, ctx);
		},
		context,
		{ principal: page.as },
	);

shot("times", { ...VIEWPORT, width: 1500 }, async () => {
	const model = await scripted([
		callAnswer("bash", { command: "sleep 2.4; echo '214 tests passed'" }),
		callAnswer("bash", { command: "echo 'importing...'; sleep 14" }),
		"Both pass, and the import from scratch takes **14 seconds** now.",
	]);
	const place = await project("import");
	const main = await session(place, "Speed up the import", model);
	await detail(4);
	await visit(place, main);
	await say(main, "is the import faster now? run the tests too");
	await page.browser.wait(`document.querySelectorAll('[data-row-key^="s:"]').length === 2`);
	await new Promise((done) => setTimeout(done, 4000));
	await shoot("times", { x: 304, y: 100, width: 1196, height: 300 });
	await detail(2);
});

shot("chips", NARROW, async () => {
	const model = await scripted([
		"Done, the report has all three quarters now:\n\n- `/srv/money/reports/2026-q3.md`\n- `/srv/money/scripts/quarterly.py`",
	]);
	const place = await project("reports");
	const main = await session(place, "Quarterly report", model);
	await say(main, "add Q3 to the report");
	await visit(place, main);
	await answered("quarters");
	const chip = "[data-transcript-answer] [data-mention-copy]";
	await page.browser.wait(`document.querySelector('${chip}') !== null`);
	await page.browser.settled(chip);
	const { x, y, width, height } = await page.browser.box(chip);
	const at = { x: x + width / 2, y: y + height / 2, button: "right", clickCount: 1 };
	await page.browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
	await page.browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
	await shoot("chips", card(90));
});

shot("cache", NARROW, async () => {
	const model = await scripted([
		"The log has 1,204 failed logins, nearly all from one address.",
		`${COLD}Yes, block it. It tried 900 names in four minutes and none of them exist here. [<mood>🧐</mood>]`,
	]);
	const place = await project("server");
	const main = await session(place, "Failed logins", model);
	const log = Array.from({ length: 2500 }, (_, i) => `Dec 28 03:${i % 60} sshd: failed login ${i}`).join("\n");
	await say(main, `what is in this log?\n${log}`);
	await visit(place, main);
	await answered("1,204");
	await say(main, "should I block it?");
	await answered("block it");
	await shoot("cache", { ...card(332), height: 388 });
});

shot("mood", { ...NARROW, height: 560 }, async () => {
	const model = await scripted([
		`[<mood>🤔</mood>] The test passes alone and fails in the suite, so something before it leaves state behind.

[<mood>😤</mood>] Not the database. Not the clock either. Two wrong guesses.

[<mood>🥳</mood>] Got it: \`cache.test.ts\` sets the time zone to **Kathmandu** and never puts it back.`,
	]);
	const place = await project("api");
	const main = await session(place, "Flaky date test", model);
	await say(main, "why is the date test flaky?");
	await visit(place, main);
	await answered("Kathmandu");
	await shoot("mood", card(112));
});

shot("subagents", NARROW, async () => {
	const names = ["dead-code", "slow-tests", "stale-docs"];
	const code = `await Promise.all(${JSON.stringify(names)}.map((name) => tools.pi__subagents__tools__spawn({ name, task: "Look for " + name, tools: [], once: true })));`;
	const model = await scripted([
		callAnswer("codemode", { code }),
		"All three are back: **two** dead modules, **one** test that sleeps for 40 s, and a README that still mentions Python 2.",
	]);
	const place = await project("cleanup");
	const main = await session(place, "Spring cleaning", model);
	await say(main, "find dead code, slow tests and stale docs");
	await visit(place, main);
	await answered("three are back");
	await page.browser.click("[data-pasky-archived-subagents-trigger]");
	await page.browser.wait(`document.querySelector("[data-pasky-archived-subagents-list]") !== null`);
	await shoot("subagents", card(400));
});

shot("things", { ...VIEWPORT, width: 1000, height: 484 }, async () => {
	const bars = [62, 71, 55, 80, 48, 90, 84]
		.map((height, i) => `<i style="height:${height}%"><b>${"MTWTFSS"[i]}</b></i>`)
		.join("");
	const html = `<!doctype html><style>body{margin:0;height:100vh;display:flex;flex-direction:column;background:#161616;color:#ddd;font:15px sans-serif}h1{font-size:17px;margin:20px}div{flex:1;display:flex;gap:12px;align-items:end;margin:0 20px 40px}i{flex:1;background:#7fd1ae;border-radius:4px 4px 0 0;position:relative}b{position:absolute;bottom:-24px;width:100%;text-align:center;font-style:normal;font-weight:400}</style><h1>Sleep score by day</h1><div>${bars}</div>`;
	const code = `return await tools.pi__html_widgets__widget__make({ name: "Sleep by day", html: ${JSON.stringify(html)} });`;
	const model = await scripted([
		callAnswer("codemode", { code }),
		"Charted it. **Friday** is your worst night, right after the late coffee on Thursday.",
	]);
	const place = await project("sleep");
	const main = await session(place, "Sleep against coffee", model);
	await say(main, "chart my sleep by weekday");
	await visit(place, main);
	await answered("Charted");
	await page.browser.wait(`document.querySelector("iframe") !== null`);
	await shoot("things", { x: 304, y: 0, width: 696, height: 484 });
});

shot("quick-project", VIEWPORT, async () => {
	for (const name of ["shelf-bracket", "shelf-lights", "sleep-log"]) {
		await mkdir(join(home, "projects", name), { recursive: true });
	}
	await visit();
	await page.browser.wait(`document.querySelector("[data-command-menu-button]") !== null`);
	await page.browser.click("[data-command-menu-button]");
	await page.browser.wait(`document.activeElement?.tagName === "INPUT"`);
	await page.browser.call("Input.insertText", { text: "Quick new" });
	await page.browser.wait(`document.querySelector('[data-command-row^="Quick new"]') !== null`);
	await page.browser.enter();
	await new Promise((done) => setTimeout(done, 800));
	await page.browser.call("Input.insertText", { text: `${home}/projects/s` });
	await shoot("quick-project", card(42, 212));
});

shot("compaction", NARROW, async () => {
	const thing = await page.server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: store.pi, kind: CompactionKind.name, from: "" });
			const [row] = (await until(list.list, (value) => value.rows.length > 0, ctx)).rows;
			return idOf(CompactionKind, row!)!;
		},
		context,
		{ principal: page.as },
	);
	await page.open(`/w/${store.pi}/t/${thing}`);
	await new Promise((done) => setTimeout(done, 2000));
	await shoot("compaction", card(180));
});
