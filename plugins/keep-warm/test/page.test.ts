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

/** How long Pi Roam keeps what a screen lets go of, and the plugin a session that works unseen. */
const LINGER = 30_000;
const WORKING = 150_000;

/** In the page: two frames drawn, then nothing left to do (frames asked for meanwhile, or a quiet page gets no idle time). */
const SETTLED = `new Promise((done) => {
	const frame = () => { asked = requestAnimationFrame(frame); };
	let asked;
	requestAnimationFrame(() => requestAnimationFrame(() => {
		requestIdleCallback(() => { cancelAnimationFrame(asked); done(); });
		frame();
	}));
})`;

/**
 * In the page: a connection with 100 ms round trips that delivers nothing while `window.cut` is set, and the two long
 * timers held until the test lets their time pass (`elapse`), so no wait here races the machine's speed.
 * `heard(words)`: how many messages with these words were delivered. `quiet()`: once nothing was sent or delivered for
 * five round trips.
 */
const IN_PAGE = `{
	const Plain = WebSocket;
	const [start, stop] = [window.setTimeout, window.clearTimeout];
	const waiting = [];
	const texts = [];
	const deliver = (run) => setTimeout(() => (window.cut ? waiting.push(run) : run()), 50);
	window.mend = () => { window.cut = false; for (const run of waiting.splice(0)) run(); };
	window.heard = (words) => texts.filter((text) => text.includes(words)).length;
	let quietFrom = 0;
	const busy = () => { quietFrom = performance.now() + 500; };
	window.quiet = async () => {
		busy();
		while (performance.now() < quietFrom) await new Promise((done) => start(done, 50));
	};
	const arrived = (event, hear) => deliver(() => {
		busy();
		texts.push(typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data));
		hear(event);
	});
	window.WebSocket = class extends Plain {
		send(data) { busy(); setTimeout(() => this.readyState === 1 && super.send(data), 50); }
		addEventListener(type, listener, options) {
			if (type !== "message") return super.addEventListener(type, listener, options);
			const hear = typeof listener === "function" ? listener.bind(this) : (event) => listener.handleEvent(event);
			super.addEventListener(type, (event) => arrived(event, hear), options);
		}
		set onmessage(listener) { super.onmessage = listener && ((event) => arrived(event, (it) => listener.call(this, it))); }
	};
	const held = new Map();
	if (!${REAL}) {
		window.setTimeout = (run, ms, ...args) => {
			if (ms !== ${LINGER} && ms !== ${WORKING}) return start(run, ms, ...args);
			const id = start(() => {}, 0);
			held.set(id, { ms, run: () => run(...args) });
			return id;
		};
		window.clearTimeout = (id) => { held.delete(id); stop(id); };
	}
	window.pending = (ms) => [...held.values()].filter((timer) => timer.ms === ms).length;
	window.elapse = (ms) => {
		for (const [id, timer] of [...held]) if (timer.ms === ms && held.delete(id)) timer.run();
	};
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

		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: IN_PAGE });
		await page.open(`/w/${store.pi}/${first}?app=pi.coding.app`);
		await browser.wait(shows("Words of the first"));
		await go(second);
		await browser.wait(shows("Words of the second"));
		/** Lets `ms` pass once something waits for it, and the page act on it. */
		const elapse = async (ms: number) => {
			await browser.wait(`window.pending(${ms}) > 0`);
			await browser.evaluate(`window.elapse(${ms})`);
			await browser.evaluate(SETTLED);
		};
		await browser.evaluate(SETTLED);
		// real time: only when asked to measure it (KEEP_WARM_REAL)
		if (REAL) await new Promise((done) => setTimeout(done, LINGER + 2000));
		else await elapse(LINGER);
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

		// What follows needs the held timers.
		if (BASELINE || REAL) return;
		// One that goes on working unseen is let go of, and held again once it is done.
		const says = (attention: "working" | "none") =>
			store.setFacts(
				{ row: second, kind: SessionWorkspace.name, attention, touchedAt: Date.now() as EpochMs },
				context,
			);
		/** Goes to the second session with the link cut: its text shows from what the page kept, or not at all. */
		const showsUnconnected = async (kept: boolean, otherwise = "") => {
			await browser.evaluate("window.cut = true");
			await go(second);
			await browser.wait(`location.pathname.includes("${second}")`);
			if (kept) await browser.wait(shows("Words of the second"));
			else {
				// Nothing can arrive: what isn't drawn once the page has long been idle isn't there.
				for (let i = 0; i < 10; i++) await browser.evaluate(SETTLED);
				assert.equal(await browser.evaluate(shows("Words of the second")), false, otherwise);
			}
			await browser.evaluate("window.mend()");
			await browser.wait(shows("Words of the second"));
			await go(first);
			await browser.wait(shows("Words of the first"));
		};
		/** The second session goes on working until its text is let go of. */
		const workedLong = async () => {
			await elapse(WORKING);
			await elapse(LINGER);
		};
		await says("working");
		await workedLong();
		await showsUnconnected(false, "it was kept while working");
		await workedLong();
		const heard = await browser.evaluate<number>(`window.heard("Words of the second")`);
		await says("none");
		await browser.wait(`window.heard("Words of the second") > ${heard}`);
		await showsUnconnected(true);

		// An archived session is let go of: restored, it loads as one never visited.
		await elapse(LINGER);
		const row = `document.querySelector('[data-coding-item="${second}"]')`;
		await store.setArchived({ parent: store.pi, workspace: second, archived: true }, context);
		await browser.wait(`${row} === null`);
		// Its whole screen, not only what its row in the sidebar held.
		await browser.wait(`window.pending(${LINGER}) > 9`);
		await elapse(LINGER);
		await store.setArchived({ parent: store.pi, workspace: second, archived: false }, context);
		await browser.wait(`${row} !== null`);
		// Were it still kept, it would be loaded again by itself now.
		await browser.evaluate("window.quiet()");
		await showsUnconnected(false, "it was kept");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
