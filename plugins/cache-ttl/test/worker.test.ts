import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { TEST_MODEL_PROVIDER, testHarness, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { CacheStatus } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROVIDERS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/providers/", import.meta.url),
);
const MENTIONS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/mentions/", import.meta.url),
);

it("publishes diagnostics and measured manual compaction through the read-only conversation status", async () => {
	const server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(server, { plugins: [ROOT, PROVIDERS, MENTIONS] }, ctx);
		try {
			const open = await h.harness(ctx);
			const main = await open.durable.root(ctx);
			const params = { session: h.session, conversation: conversationKey(main.id) };
			const read = withTicks(await h.host.get(CacheStatus, params, ctx), "read");
			assert.ok(read);
			const answer = fauxAssistantMessage("Hello.");
			answer.diagnostics = [
				{
					type: "openai_input_transformations",
					timestamp: 1,
					details: { transformations: [{ type: "reasoning", reason: "expired" }] },
				},
			];
			h.respond([answer, fauxAssistantMessage("A second answer."), fauxAssistantMessage("Summary.")]);
			assert.equal((await h.ask("First.", ctx)).status, "done");
			const first = await until(
				read.status,
				(status) => status.notices.length > 0,
				within("diagnostic visible", ctx),
			);
			assert.match(first.notices[0]!.text, /OpenAI dropped 1 reasoning item: expired/);
			assert.equal((await h.ask("Second.", ctx)).status, "done");
			await main.configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			await open.durable.waitForTask(await main.compact(undefined, ctx), ctx);
			const result = await until(
				read.status,
				(status) => status.notices.some((n) => n.kind === "compactionCosts"),
				within("compaction billed", ctx),
			);
			assert.match(result.notices.at(-1)!.text, /^Compaction: .* tokens billed/);
			assert.ok(!result.notices.some((n) => n.kind === "cacheWarming"));
			assert.deepEqual(
				h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
				[],
			);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await server.close(ctx);
	}
});
