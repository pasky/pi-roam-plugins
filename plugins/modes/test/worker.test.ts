// Real server + worker harness integration tests for pasky.modes:
// - Seeded Global Modes thing stores and updates presets cleanly via set & upsert.
// - Worker harness exposes `pasky__modes__modes__get` and `list` Code Mode tools and `<modes>` prompt section.
// - Unknown mode throws strictly (never falls back silently).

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
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ModesKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROVIDERS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/providers/", import.meta.url),
);
const MENTIONS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/mentions/", import.meta.url),
);

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT, PROVIDERS, MENTIONS] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("seeds Modes at Global, persists set/upsert, and resolves modes in Code Mode", async () => {
	const principal = await owner(t, context);
	const smartModel = {
		provider: "prov-smart" as ProviderId,
		model: "claude-opus-5-6" as ModelId,
		thinking: "low" as const,
	};
	const deepModel = {
		provider: "prov-deep" as ProviderId,
		model: "gpt-6.3-astra" as ModelId,
		thinking: "high" as const,
	};

	let modesThingId: string | undefined;
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: ModesKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden);
			await watched.stop();
			assert.ok(row !== undefined, "expected seeded Modes thing at Global");
			const thing = idOf(ModesKind, row);
			assert.ok(thing !== undefined);
			modesThingId = thing;

			const ref = await ctx.get(ModesKind.contract, { workspace: PI_WORKSPACE, thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "owner should have edit on seeded Modes");

			const saved = await edit.set(
				{
					modes: [{ name: "smart", model: smartModel, color: "mint", cycle: true }],
				},
				ctx,
			);
			assert.equal(saved.length, 1);

			const upserted = await edit.upsert(
				{
					entry: { name: "deep", model: deepModel, color: "blue", cycle: false },
				},
				ctx,
			);
			assert.equal(upserted.length, 2);
		},
		context,
		{ principal },
	);

	// Wait for the worker's holding to observe both modes before submitting the request.
	assert.ok(modesThingId !== undefined);
	await h.held(
		modesThingId as Parameters<typeof h.held>[0],
		(held) => {
			const read = withTicks(held.ref as never, "read") as { modes: { value: readonly unknown[] } } | undefined;
			return read !== undefined && read.modes.value.length === 2;
		},
		context,
	);

	// Ask the agent to run a Code Mode script that calls list(), get("deep"), and verifies get("missing") rejects.
	const getToolName = agentTool(ModesKind.name, "get");
	const listToolName = agentTool(ModesKind.name, "list");
	const script = `
		const listed = await tools.${listToolName}({});
		const deep = await tools.${getToolName}({ mode: "DEEP" });
		let missingErr = null;
		try {
			await tools.${getToolName}({ mode: "nonexistent" });
		} catch (e) {
			missingErr = String(e);
		}
		return { count: listed.modes.length, names: listed.modes.map(m => m.name), deep, missingErr };
	`;

	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);

	const res = await h.ask("Check modes", context);
	assert.equal(res.status, "done");

	// Verify the worker had zero unexpected errors.
	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);

	// Prompt contains our <modes> section listing smart and deep
	const modesSection = h.sections().get("modes") ?? "";
	assert.match(modesSection, /<modes>/);
	assert.match(modesSection, /smart \(claude-opus-5-6, low\)/);
	assert.match(modesSection, /deep \(gpt-6\.3-astra, high\)/);

	// Tool result contains exact ModelChoice for deep and error message for nonexistent
	const codemodeResult = h.results().find((r) => r.tool === "codemode");
	assert.ok(codemodeResult !== undefined, "expected codemode tool result");
	assert.equal(codemodeResult.isError, false);
	assert.match(codemodeResult.text, /"provider":\s*"prov-deep"/);
	assert.match(codemodeResult.text, /"model":\s*"gpt-6\.3-astra"/);
	assert.match(codemodeResult.text, /"thinking":\s*"high"/);
	assert.match(codemodeResult.text, /Unknown mode/);
});
