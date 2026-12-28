// A right-click on a file chip in the real app: a full page, as the chip, its markup and what a copy gives are Pi Roam's.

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
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PATH = "/srv/work/src/report.ts";
const CHIP = "[data-transcript-answer] [data-mention-copy]";

it("copies a file chip's full path after a right-click on it, shown selected and not opened", async () => {
	const page = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	try {
		const { browser, server, as } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "person", person: as.person } as const;
		const script = [`- \`${PATH}\`\n- Other words`];
		const provider = await testModelProvider(server, { workspace: store.pi, by: as, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const workspace = await store.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: store.pi, name: "Chips", input: { model }, by },
			context,
		);
		const session = sessionOf(workspace);
		await server.host.root(
			async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
				const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
				const feed = await ctx.get(AgentConversation, { session, conversation });
				await withTicks(feed, "send")!.submit({ parts: ["Hi"], whenBusy: "steer", requestId: uuidv7() }, ctx);
			},
			context,
			{ principal: as },
		);

		await page.open(`/w/${store.pi}/${workspace}`);
		await browser.wait(`document.querySelector('${CHIP}') !== null`);
		await browser.settled(CHIP);
		await browser.evaluate(
			`void addEventListener("copy", (event) => { window.copied = event.clipboardData.getData("text/plain"); })`,
		);
		const address = await browser.evaluate("location.href");
		const { x, y, width, height } = await browser.box(CHIP);
		const at = { x: x + width / 2, y: y + height / 2, button: "right", clickCount: 1 };
		await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
		await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
		// What the browser's menu offers Copy by, and the name highlighted: once, without its unseen twin.
		await browser.wait(`document.queryCommandEnabled("copy")`);
		assert.equal(await browser.evaluate("getSelection().toString().trim()"), PATH);
		await browser.call("Input.dispatchKeyEvent", {
			type: "rawKeyDown",
			key: "c",
			code: "KeyC",
			modifiers: 2,
			windowsVirtualKeyCode: 67,
			commands: ["copy"],
		});
		await browser.wait(`window.copied !== undefined`);
		assert.equal(await browser.evaluate("window.copied"), PATH);
		// Still selected, for a second copy.
		assert.equal(await browser.evaluate("getSelection().toString().trim()"), PATH);
		assert.equal(await browser.evaluate("location.href"), address);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
