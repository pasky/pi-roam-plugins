// Search messages… in the real app: the command is Pi Roam's own and the index is fed by a session's real worker.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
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
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { MessageSearch } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ARCHIVED = "[data-search-archived-hit]";
/** Every result's text, top to bottom. */
const RESULTS = `[...document.querySelectorAll('[data-search-hit], ${ARCHIVED}')].map((row) => row.textContent)`;

it("finds an archived session by message and by name, for those who may see it, and restores and opens it on a pick", async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const provider = await testModelProvider(server, { workspace: store.pi, by: as, script: ["Noted."] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const make = (name: string) =>
			store.makeWorkspace({ kind: SessionWorkspace.name, workspace: store.pi, name, input: { model }, by }, context);
		const say = (workspace: WorkspaceId, texts: readonly string[]) =>
			server.host.root(
				async (ctx) => {
					const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
					const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
					const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
					const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
					const feed = await ctx.get(AgentConversation, { session: sessionOf(workspace), conversation });
					for (const text of texts)
						await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
				},
				context,
				{ principal: as },
			);
		const workspace = await make("Old purchase");
		const search = (principal: typeof as, limit = 5) =>
			server.host.root(
				async (ctx) => (await ctx.get(MessageSearch, {})).search({ query: "keyboard", limit }, ctx),
				context,
				{ principal },
			);
		await say(workspace, ["I need a dumb keyboard"]);
		const chatty = await make("Chatty");
		await say(chatty, ["keyboard", "keyboard keyboard", "the keyboard"]);

		await page.open(`/w/${store.pi}/${workspace}`);
		await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
		await store.setArchived({ parent: store.pi, workspace, archived: true }, context);
		const deadline = Date.now() + 10_000;
		const found = async () => (await search(as)).hits.map((hit) => `${hit.title} ${hit.archivedIn}`);
		while ((await found()).length < 4 && Date.now() < deadline) await new Promise((done) => setTimeout(done, 50));
		const [first, second, ...others] = await found();
		assert.deepEqual(
			[first, second].sort(),
			["Chatty null", `Old purchase ${store.pi}`],
			"each session's best first",
		);
		assert.deepEqual(others, ["Chatty null", "Chatty null"]);
		assert.partialDeepStrictEqual(await search(as), { sessions: 2, cut: false });
		assert.partialDeepStrictEqual(await search(as, 3), { sessions: 2, cut: true });
		const stranger = await person(server, { name: "Stranger" }, context);
		await assert.rejects(search(stranger), "only owners");

		await page.open(`/w/${store.pi}?app=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-command-menu-button]") !== null`);
		// A page that has loaded before, as people's have.
		await browser.reload();
		const ask = async (query: string) => {
			await browser.click("[data-command-menu-button]");
			await browser.wait(`document.querySelector("[data-command-menu] input") !== null`);
			await browser.type("[data-command-menu] input", query);
		};
		const arrived = async () => {
			await browser.wait(`location.pathname.startsWith("/w/") && location.pathname.includes("${workspace}")`);
			await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
			await browser.wait(`document.querySelector("[data-command-menu]") === null`);
			await browser.wait(`document.querySelector("[data-coding-places]") !== null`);
			assert.equal(await browser.evaluate(`new URL(location.href).searchParams.get("view")`), null);
		};
		await ask("keyboard");
		const command = `[data-command-row="Search messages for “keyboard”"]`;
		await browser.wait(`document.querySelector('${command}') !== null`);
		await browser.wait(`document.querySelector("[data-command-menu] [data-command-row]").matches('${command}')`);
		await browser.click(command);
		await browser.wait(`${RESULTS}.length === 4`);
		const results = await browser.evaluate<string[]>(RESULTS);
		assert.ok(
			results.slice(0, 2).some((text) => /^Archived · Old purchase.*I need a dumb keyboard/s.test(text)),
			"above Chatty's other matches",
		);
		assert.match(await browser.text("[data-command-menu]"), /4 matching messages in 2 sessions/);
		assert.equal(await browser.text(`${ARCHIVED} strong`), "keyboard");
		await browser.click(ARCHIVED);
		await arrived();

		// By its name, from the sidebar's search button.
		// With no app that places open with, an address naming none shows a session bare, without the sidebar.
		await store.setOpensWith({ workspace: store.pi, opensWith: null }, context);
		await page.open(`/w/${store.pi}?app=pi.coding.app`);
		await store.setArchived({ parent: store.pi, workspace, archived: true }, context);
		await ask("purchase");
		const named = `[data-command-row="Restore: Old purchase"]`;
		await browser.wait(`document.querySelector('${named}') !== null`);
		await browser.click(named);
		await arrived();
		// Back leads past the address that restores, or it would show the session again. Archived only then: Pi Roam itself leaves a shown session that gets archived, and Back would come on top of that.
		await browser.back();
		await browser.wait(`!location.pathname.includes("${workspace}")`);
		await store.setArchived({ parent: store.pi, workspace, archived: true }, context);
		while (!(await found()).includes(`Old purchase ${store.pi}`)) await new Promise((done) => setTimeout(done, 20));

		// A live session of the same name comes first, also before the list is whole: a quick Enter restores nothing.
		await make("Old purchase");
		await page.open(`/w/${store.pi}?app=pi.coding.app`);
		await browser.evaluate(`void (window.firsts = new Set(), setInterval(() => {
			window.firsts.add(document.querySelector("[data-command-menu] [data-command-row]")?.dataset.commandRow);
		}, 4))`);
		await ask("purchase");
		await browser.wait(`document.querySelector('${named}') !== null`);
		const firsts = await browser.evaluate<(string | null)[]>("[...window.firsts]");
		assert.ok(firsts.includes("Old purchase"));
		// A typo taken back at once, too.
		await browser.type("[data-command-menu] input", "x");
		// real time: a person's key, then Backspace, around the search's own typing pause
		await new Promise((done) => setTimeout(done, 175));
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", windowsVirtualKeyCode: 8 });
		await browser.wait(`document.querySelector("[data-command-menu] input").value === "purchase"`);
		await browser.wait(`document.querySelector('${named}:not([aria-disabled="true"])') !== null`);
		assert.ok(
			!(await browser.evaluate<(string | null)[]>("[...window.firsts]")).includes("Restore: Old purchase"),
			"never the archived one first",
		);

		// Every match, on a page of its own.
		await browser.click(`[data-command-row="All archived sessions named “purchase”"]`);
		await browser.wait(`document.querySelector("[data-search-archived-name]") !== null`);
		assert.match(await browser.text("[data-command-menu]"), /1 archived session · pick one.*Old purchase/s);
		await browser.click("[data-search-archived-name]");
		await arrived();
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
