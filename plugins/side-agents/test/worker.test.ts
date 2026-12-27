// Real server + worker harness integration tests for pasky.side-agents:
// - Verifies clean plugin loading on server + worker with zero registry conflicts or unbound errors.
// - Verifies seeded Global `pasky.side-agents.tools` thing and per-workspace start-screen toggle persistence.
// - Verifies `pasky__side_agents__tools__list` runs cleanly in Code Mode and non-side-agent sessions emit no `<side_agent>` prompt section.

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
import { SideAgentDirectory, SideAgentToolsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("loads cleanly without registry conflicts, persists per-workspace toggle, and executes list tool", async () => {
	const principal = await owner(t, context);

	let toolsThingId: string | undefined;
	await t.host.root(
		async (ctx) => {
			// Verify seeded Side agents tools thing at Global.
			const list = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: SideAgentToolsKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden);
			await watched.stop();
			assert.ok(row !== undefined, "expected seeded Side agents thing at Global");
			const thing = idOf(SideAgentToolsKind, row);
			assert.ok(thing !== undefined);
			toolsThingId = thing;

			// Verify per-workspace toggle persistence via SideAgentDirectory.
			const dir = await ctx.get(SideAgentDirectory, {});
			try {
				const use = withTicks(dir, "use");
				assert.ok(use !== undefined, "owner should have `use` tick on SideAgentDirectory");
				const before = await use.getToggle({ workspace: PI_WORKSPACE }, ctx);
				assert.equal(before.enabled, false);

				const enabled = await use.setToggle({ workspace: PI_WORKSPACE, enabled: true }, ctx);
				assert.equal(enabled.enabled, true);

				const after = await use.getToggle({ workspace: PI_WORKSPACE }, ctx);
				assert.equal(after.enabled, true);

				// Reset back to false.
				await use.setToggle({ workspace: PI_WORKSPACE, enabled: false }, ctx);
			} finally {
				dir.release();
			}
		},
		context,
		{ principal },
	);

	assert.ok(toolsThingId !== undefined);
	await h.held(toolsThingId as Parameters<typeof h.held>[0], () => true, context);

	const listToolName = agentTool(SideAgentToolsKind.name, "list");
	const script = `return await tools.${listToolName}({});`;

	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: script })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("All clear.")]),
	]);

	const res = await h.ask("List side agents", context);
	assert.equal(res.status, "done");

	// Strictly zero harness errors (including zero registry_conflict!).
	assert.deepEqual(h.errors, []);

	// Non-side-agent session should NOT emit `<side_agent>` section (prompt-cache clean).
	assert.equal(h.sections().has("side_agent"), false);

	const codemodeResult = h.results().find((r) => r.tool === "codemode");
	assert.ok(codemodeResult !== undefined);
	assert.equal(codemodeResult.isError, false);
	assert.match(codemodeResult.text, /"self":\s*null/);
	assert.match(codemodeResult.text, /"children":\s*\[\]/);
});
