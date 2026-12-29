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
import { ArchivedSearch } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ARCHIVED = "[data-search-archived-hit]";

it("finds an archived session's message, for those who may see it, and restores and opens it on a pick", async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const provider = await testModelProvider(server, { workspace: store.pi, by: as, script: ["Noted."] }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const workspace = await store.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: store.pi, name: "Old purchase", input: { model }, by },
			context,
		);
		const session = sessionOf(workspace);
		const search = (principal: typeof as) =>
			server.host.root(
				async (ctx) => (await ctx.get(ArchivedSearch, {})).search({ query: "keyboard", limit: 5 }, ctx),
				context,
				{ principal },
			);
		await server.host.root(
			async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
				const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
				const feed = await ctx.get(AgentConversation, { session, conversation });
				await withTicks(feed, "send")!.submit(
					{ parts: ["I need a dumb keyboard"], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				);
			},
			context,
			{ principal: as },
		);

		await page.open(`/w/${store.pi}/${workspace}`);
		await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
		assert.deepEqual(await search(as), [], "a live session is the stock search's");

		await store.setArchived({ parent: store.pi, workspace, archived: true }, context);
		const deadline = Date.now() + 10_000;
		let hits = await search(as);
		while (hits.length === 0 && Date.now() < deadline) {
			await new Promise((done) => setTimeout(done, 100));
			hits = await search(as);
		}
		assert.deepEqual(
			hits.map(({ title, parent, session }) => ({ title, parent, session })),
			[{ title: "Old purchase", parent: store.pi, session }],
		);
		const stranger = await person(server, { name: "Stranger" }, context);
		assert.deepEqual(await search(stranger), [], "no role there, no match");

		await page.open(`/w/${store.pi}?app=pi.coding.app`);
		await browser.click("[data-command-menu-button]");
		await browser.wait(`document.querySelector("[data-command-menu] input") !== null`);
		await browser.type("[data-command-menu] input", "keyboard");
		const command = `[data-command-row="Search messages for “keyboard”"]`;
		await browser.wait(`document.querySelector('${command}') !== null`);
		await browser.click(command);
		await browser.wait(`document.querySelector("${ARCHIVED}") !== null`);
		assert.match(await browser.text(ARCHIVED), /Old purchase · Archived.*I need a dumb keyboard/s);
		assert.equal(await browser.text(`${ARCHIVED} strong`), "keyboard");
		await browser.click(ARCHIVED);
		await browser.wait(`location.pathname.includes("${workspace}")`);
		await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
		await browser.wait(`document.querySelector("[data-command-menu]") === null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
