// Real server + worker harness integration tests for pasky.compaction:
// - Seeds Global Compaction policy thing with `openai-codex/gpt-6.3-astra` -> `reserveTokens: 550000`.
// - Exposes `pasky__compaction__policy__get` returning active config and resolved model override diagnostics.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { CompactionKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROVIDERS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/providers/", import.meta.url),
);

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT, PROVIDERS] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("seeds Compaction policy at Global and resolves overrides through Code Mode", async () => {
	const principal = await owner(t, context);

	let policyThingId: string | undefined;
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompactionKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden);
			await watched.stop();
			assert.ok(row !== undefined, "expected seeded Compaction policy thing at Global");
			const thing = idOf(CompactionKind, row);
			assert.ok(thing !== undefined);
			policyThingId = thing;

			const ref = await ctx.get(CompactionKind.contract, { workspace: PI_WORKSPACE, thing });
			const read = withTicks(ref, "read");
			assert.ok(read !== undefined);
			assert.equal(read.config.value.rules[0]?.match, "openai-codex/gpt-6.3-astra");
			assert.equal(read.config.value.rules[0]?.reserveTokens, 550_000);

			// Update with a wildcard rule so it matches the test model provider's model too.
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined);
			await edit.set(
				{
					config: {
						keepRecentTokens: 15_000,
						rules: [{ match: "*", reserveTokens: 10_000 }],
					},
				},
				ctx,
			);
		},
		context,
		{ principal },
	);

	assert.ok(policyThingId !== undefined);
	await h.held(
		policyThingId as Parameters<typeof h.held>[0],
		(held) => {
			const read = withTicks(held.ref as never, "read") as
				| { config: { value: { keepRecentTokens?: number } } }
				| undefined;
			return read?.config.value.keepRecentTokens === 15_000;
		},
		context,
	);

	const getToolName = agentTool(CompactionKind.name, "get");
	const script = `return await tools.${getToolName}({});`;
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);

	const res = await h.ask("Check compaction policy", context);
	assert.equal(res.status, "done");
	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);

	const codemodeResult = h.results().find((r) => r.tool === "codemode");
	assert.ok(codemodeResult !== undefined);
	assert.equal(codemodeResult.isError, false);
	assert.match(codemodeResult.text, /"keepRecentTokens":\s*15000/);
	assert.match(codemodeResult.text, /"reserveTokens":\s*10000/);
});
