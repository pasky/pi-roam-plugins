// Exercise the real Global switch, session worker and the sections Durable actually sends to the provider.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type Reference,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { MoodKind } from "../contract.ts";
import { committedMood } from "../mood.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("the Global switch adds and withdraws just mood_indicator between requests", async (t) => {
	const server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const worker = await testHarness(
		server,
		{ plugins: [ROOT, builtInPlugin("mentions"), builtInPlugin("providers")] },
		context,
	);
	try {
		const principal = await owner(server, context);
		const workspace = PI_WORKSPACE;
		await server.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace, kind: MoodKind.name, from: "" });
				const watch = await list.list.watch(ctx);
				const row = watch.value.rows.find((entry) => !entry.hidden);
				await watch.stop();
				assert.ok(row);
				const thing = idOf(MoodKind, row);
				assert.ok(thing);
				const edit = withTicks(await ctx.get(MoodKind.contract, { workspace, thing }), "edit");
				assert.ok(edit);
				const held = await worker.held(thing, () => true, ctx);
				// The held reference is erased; its id above was checked against MoodKind.
				const read = withTicks(held.ref as unknown as Reference<typeof MoodKind.contract>, "read");
				assert.ok(read);

				const ask = async (reply = "Done.") => {
					worker.respond([fauxAssistantMessage(reply)]);
					assert.equal((await worker.ask("Check mood.", ctx)).status, "done");
					assert.ok(worker.sections().has("senders"));
					return worker.sections().get("mood_indicator");
				};
				const reply = "Done. [<mood>🎉</mood>]";
				const first = await ask(reply);
				assert.ok(first);
				assert.match(first, /^<mood_indicator>\n## Mood indicator/);
				assert.match(first, /`\[<mood>X<\/mood>\]`/);
				assert.doesNotMatch(first, /\*\[<mood>X<\/mood>\]\*/);
				assert.match(first, /whenever your felt state shifts/);

				// The same source goes to the footer and back into model context, never a display rewrite.
				const { durable } = await worker.harness(ctx);
				const conversation = await durable.conversation(ROOT_CONVERSATION_ID, ctx);
				assert.ok(conversation);
				const { entries } = await conversation.context(ctx);
				assert.equal(committedMood(entries), "🎉");
				const answer = entries.flatMap((entry) => entry.model ?? []).findLast((msg) => msg.role === "assistant");
				const block = answer?.content[0];
				assert.ok(block?.type === "text");
				assert.equal(block.text, reply);

				for (const enabled of [false, true]) {
					await edit.set({ enabled }, ctx);
					await until(read.enabled, (value) => value === enabled, within("worker received switch", ctx));
					assert.equal(await ask(), enabled ? first : undefined);
				}
			},
			context,
			{ principal },
		);
		assert.deepEqual(worker.errors, []);
	} finally {
		await worker.close(context);
	}
});
