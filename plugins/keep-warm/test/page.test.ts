// Switching back to a session in the real app: a full page, as what is held and when it is let go are Pi Roam's.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	idOf,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

// KEEP_WARM_BASELINE measures Pi Roam without the plugin; KEEP_WARM_REAL waits its real 30 s instead of a shortened one.
const BASELINE = process.env.KEEP_WARM_BASELINE !== undefined;
const REAL = process.env.KEEP_WARM_REAL !== undefined;
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/**
 * A connection with 100 ms round trips that delivers nothing while `window.cut` is set, and Pi Roam's 30 s linger cut to
 * 300 ms, the plugin's 150 s to 600 ms.
 */
const SLOW_LINK = `{
	const Plain = WebSocket;
	const waiting = [];
	const deliver = (run) => setTimeout(() => (window.cut ? waiting.push(run) : run()), 50);
	window.mend = () => { window.cut = false; for (const run of waiting.splice(0)) run(); };
	window.WebSocket = class extends Plain {
		send(data) { setTimeout(() => this.readyState === 1 && super.send(data), 50); }
		addEventListener(type, listener, options) {
			if (type !== "message") return super.addEventListener(type, listener, options);
			const hear = typeof listener === "function" ? listener.bind(this) : (event) => listener.handleEvent(event);
			super.addEventListener(type, (event) => deliver(() => hear(event)), options);
		}
		set onmessage(listener) { super.onmessage = listener && ((event) => deliver(() => listener.call(this, event))); }
	};
	const later = setTimeout;
	if (!${REAL}) window.setTimeout = (run, ms, ...args) => later(run, ({ 30000: 300, 150000: 600 })[ms] ?? ms, ...args);
}`;

it("draws a session's text on return before the server answers, long after Pi Roam would have let go of it", async () => {
	const plugins = BASELINE ? [TEST_MODEL_PROVIDER] : [ROOT, TEST_MODEL_PROVIDER];
	const page = await openPage({ plugins, as: owner, viewport: DESKTOP }, context);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const provider = await testModelProvider(
			server,
			{ workspace: store.pi, by: as, script: ["The answer"] },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const make = (name: string) =>
			store.makeWorkspace({ kind: SessionWorkspace.name, workspace: store.pi, name, input: { model }, by }, context);
		const say = (workspace: WorkspaceId, words: string) =>
			server.host.root(
				async (ctx) => {
					const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
					const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
					const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
					const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
					const feed = await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation });
					await withTicks(feed, "send")!.submit({ parts: [words], whenBusy: "steer", requestId: uuidv7() }, ctx);
				},
				context,
				{ principal: as },
			);
		const first = await make("First");
		const second = await make("Second");
		await say(first, "Words of the first");
		await say(second, "Words of the second");
		const shows = (words: string) =>
			`[...document.querySelectorAll("[data-transcript]")].some((each) => each.textContent.includes("${words}"))`;
		const go = (to: WorkspaceId) =>
			browser.evaluate(`document.querySelector('a[data-coding-row="${to}"], [data-coding-row="${to}"] a').click()`);

		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: SLOW_LINK });
		await page.open(`/w/${store.pi}/${first}?app=pi.coding.app`);
		await browser.wait(shows("Words of the first"));
		await go(second);
		await browser.wait(shows("Words of the second"));
		await new Promise((done) => setTimeout(done, REAL ? 32_000 : 1500));
		await browser.evaluate(`window.cut = ${!BASELINE}`);
		await say(first, "Said meanwhile");
		await browser.evaluate(`{
			const start = performance.now();
			document.querySelector('a[data-coding-row="${first}"], [data-coding-row="${first}"] a').click();
			const look = () => {
				if (${shows("Words of the first")}) window.took = performance.now() - start;
				else requestAnimationFrame(look);
			};
			requestAnimationFrame(look);
		}`);
		await browser.wait("window.took !== undefined");
		console.log(`# back after ${Math.round(await browser.evaluate<number>("window.took"))} ms`);
		// The whole screen, not its text alone: the composer is there before the server answers too.
		if (!BASELINE) await browser.wait(`document.querySelector("[data-composer-field]") !== null`);
		if (!BASELINE) assert.equal(await browser.evaluate(shows("Said meanwhile")), false, "the link was not cut");
		await browser.evaluate("window.mend()");
		await browser.wait(shows("Said meanwhile"));

		// What follows needs the shortened times.
		if (BASELINE || REAL) return;
		// One that goes on working unseen is let go of, and held again once it is done.
		const says = (attention: "working" | "none") =>
			store.setFacts(
				{ row: second, kind: SessionWorkspace.name, attention, touchedAt: Date.now() as EpochMs },
				context,
			);
		const showsUnconnected = async () => {
			await browser.evaluate("window.cut = true");
			await go(second);
			await new Promise((done) => setTimeout(done, 500));
			const shown = await browser.evaluate(shows("Words of the second"));
			await browser.evaluate("window.mend()");
			await browser.wait(shows("Words of the second"));
			await go(first);
			await browser.wait(shows("Words of the first"));
			return shown;
		};
		await says("working");
		await new Promise((done) => setTimeout(done, 1500));
		assert.equal(await showsUnconnected(), false, "it was kept while working");
		await new Promise((done) => setTimeout(done, 1500));
		await says("none");
		await new Promise((done) => setTimeout(done, 1000));
		assert.equal(await showsUnconnected(), true, "it was not held again when done");

		// An archived session is let go of: restored, it loads as one never visited.
		const row = `document.querySelector('[data-coding-item="${second}"]')`;
		await store.setArchived({ parent: store.pi, workspace: second, archived: true }, context);
		await browser.wait(`${row} === null`);
		await new Promise((done) => setTimeout(done, 1000));
		await store.setArchived({ parent: store.pi, workspace: second, archived: false }, context);
		await browser.wait(`${row} !== null`);
		await new Promise((done) => setTimeout(done, 1000));
		assert.equal(await showsUnconnected(), false, "it was kept");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
