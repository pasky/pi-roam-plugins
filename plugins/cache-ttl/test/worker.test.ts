import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, until, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { TEST_MODEL_PROVIDER, testHarness, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { CacheNoticeEntry, CacheStatus } from "../contract.ts";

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
			// Verify passive non-model inline notice entries were written into the transcript for both events.
			let inlineEntries: readonly { kind: string; data?: unknown; model?: unknown }[] = [];
			for (let attempt = 0; attempt < 20; attempt++) {
				const page = await main.entries({ order: "ascending" }, 50, undefined, ctx);
				inlineEntries = page.items.filter((e) => e.kind === CacheNoticeEntry.kind);
				if (inlineEntries.length >= 2) break;
				await new Promise((r) => setTimeout(r, 25));
			}
			assert.equal(inlineEntries.length, 2);
			assert.equal(inlineEntries[0]!.model, undefined, "inline notice carries no model message");
			assert.match((inlineEntries[0]!.data as { text: string }).text, /OpenAI dropped 1 reasoning item: expired/);
			assert.match((inlineEntries[1]!.data as { text: string }).text, /^Compaction: .* tokens billed/);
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

it("hydrates prior history before the first request on a cold conversation so idle cache misses are never dropped", async () => {
	const server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(server, { plugins: [ROOT, PROVIDERS, MENTIONS] }, ctx);
		try {
			const open = await h.harness(ctx);
			const main = await open.durable.root(ctx);

			// Seed an earlier cached assistant turn on main with >20k prompt tokens (faux-1 computes usage from prompt size
			// and reports `cacheWrite`, establishing `reportedCache: true`), then fork into a fresh conversation whose
			// Tracker has never observed any entries yet (same cold state as a worker waking up after restart / idle).
			const prior = fauxAssistantMessage("Earlier cached reply.");
			prior.timestamp = Date.now() - 600_000;
			h.respond([prior]);
			assert.equal((await h.ask(`Seed cached baseline. ${"alpha beta ".repeat(8000)}`, ctx)).status, "done");
			const lastMain = (await main.entries({ order: "descending" }, 1, undefined, ctx)).items[0]!;
			const cold = await main.fork(lastMain.id, { ownership: { kind: "ownerless" } }, ctx);

			// Send a prompt on `cold` BEFORE any CacheStatus observer attaches; faux-1 bills the full prompt as cacheWrite
			// with `cacheRead: 0`, producing a genuine >20k-token cache miss after 10m idle.
			const missed = fauxAssistantMessage("Re-billed reply.");
			missed.timestamp = Date.now();
			h.respond([missed]);
			const submission = await cold.submit({ type: "input", content: "Wake up after idle." }, ctx);
			await submission.wait(ctx);

			// Now subscribe to CacheStatus (as if opening the session tab after the turn finished).
			const params = { session: h.session, conversation: conversationKey(cold.id) };
			const read = withTicks(await h.host.get(CacheStatus, params, ctx), "read");
			assert.ok(read);
			const result = await until(
				read.status,
				(status) => status.notices.some((n) => n.kind === "cacheMisses"),
				within("cold-start cache miss visible", ctx),
			);
			assert.match(
				result.notices.find((n) => n.kind === "cacheMisses")!.text,
				/^Cache miss after 10m idle: \d+k tokens re-billed/,
			);
			// Verify the cache miss was also appended as a passive inline transcript entry.
			let missEntry: { kind: string; data?: unknown; model?: unknown } | undefined;
			for (let attempt = 0; attempt < 20; attempt++) {
				const page = await cold.entries({ order: "descending" }, 10, undefined, ctx);
				missEntry = page.items.find((e) => e.kind === CacheNoticeEntry.kind);
				if (missEntry) break;
				await new Promise((r) => setTimeout(r, 25));
			}
			assert.ok(missEntry !== undefined, "inline cache miss entry written to transcript");
			assert.equal(missEntry.model, undefined);
			assert.match((missEntry.data as { text: string }).text, /^Cache miss after 10m idle: \d+k tokens re-billed/);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await server.close(ctx);
	}
});
