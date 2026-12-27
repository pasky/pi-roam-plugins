// Real server + worker harness tests for pasky.tool-tweaks:
// - `read`, `edit`, and `write` are wrapped with `executionMode: "sequential"`.
// - `bash` stays unset / parallel on its own.
// - A single assistant message batching `write` -> `edit` -> `read` executes in order without racing.
// - `pi__agent_to_agent__messages__send` is wrapped so `steer` defaults to `true` (while honoring `steer: false`).

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, PI_WORKSPACE, ThingsList } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { A2A_SEND_TOOL } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TOOLS = fileURLToPath(new URL("../../../node_modules/@earendil-works/pi-roam/plugins/tools/", import.meta.url));
const ENVIRONMENTS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/environments/", import.meta.url),
);
const AGENT_TO_AGENT = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/agent-to-agent/", import.meta.url),
);

let t: TestServer;
let h: TestHarness;
let workDir: string;

beforeEach(async () => {
	workDir = mkdtempSync(join(tmpdir(), "pasky-tool-tweaks-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const principal = await owner(t, context);
	let machine: MachineId | undefined;
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, {
				workspace: PI_WORKSPACE,
				kind: "pi.environments.this-device" as KindName,
				from: "",
			});
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows[0];
			await watched.stop();
			assert.ok(row !== undefined, "expected This device thing");
			machine = row.thing as unknown as MachineId;
		},
		context,
		{ principal },
	);
	assert.ok(machine !== undefined);
	h = await testHarness(
		t,
		{
			plugins: [ROOT, TOOLS, ENVIRONMENTS, AGENT_TO_AGENT],
			location: { machine, folder: workDir as Location["folder"] },
		},
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			rmSync(workDir, { recursive: true, force: true });
		}
	}
});

it("marks read, edit, and write sequential while leaving bash parallel", async () => {
	// Wait for the harness to apply parts by triggering a simple turn first.
	h.respond([fauxAssistantMessage([fauxText("Ready.")])]);
	const ready = await h.ask("Ping", context);
	assert.equal(ready.status, "done");

	const open = await h.harness(context);
	const root = await open.durable.root(context);
	const agent = await root.agent(context);
	const byName = new Map(agent.tools.map((tool) => [tool.name, tool]));

	assert.equal(byName.get("read")?.executionMode, "sequential");
	assert.equal(byName.get("edit")?.executionMode, "sequential");
	assert.equal(byName.get("write")?.executionMode, "sequential");
	assert.notEqual(byName.get("bash")?.executionMode, "sequential");
});

it("wraps agent-to-agent send so steer defaults to true while honoring steer: false", async () => {
	h.respond([fauxAssistantMessage([fauxText("Ready.")])]);
	const ready = await h.ask("Ping", context);
	assert.equal(ready.status, "done");

	const open = await h.harness(context);
	const root = await open.durable.root(context);
	const agent = await root.agent(context);
	const send = agent.callable.find((tool) => tool.name === A2A_SEND_TOOL);
	assert.ok(send !== undefined, `expected ${A2A_SEND_TOOL} in agent.callable`);

	assert.match(send.description ?? "", /Steers the run under way by default/i);
	const params = send.parameters as { properties?: { steer?: { description?: string } } };
	assert.match(params.properties?.steer?.description ?? "", /true \(default\)/i);

	assert.ok(send.prepareArguments !== undefined);
	assert.deepEqual(send.prepareArguments({ session: "s1", message: "hi" }), {
		session: "s1",
		message: "hi",
		steer: true,
	});
	assert.deepEqual(send.prepareArguments({ session: "s1", message: "hi", steer: false }), {
		session: "s1",
		message: "hi",
		steer: false,
	});
	assert.deepEqual(send.prepareArguments({ session: "s1", message: "hi", steer: true }), {
		session: "s1",
		message: "hi",
		steer: true,
	});
});

it("runs batched write + edit + read in a single turn sequentially without racing", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("write", { path: "ordered.txt", content: "hello world\n" }),
				fauxToolCall("edit", {
					path: "ordered.txt",
					edits: [{ oldText: "world", newText: "sequential" }],
				}),
				fauxToolCall("read", { path: "ordered.txt" }),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);

	const res = await h.ask("Create, edit, and read ordered.txt in one batch", context);
	assert.equal(res.status, "done");

	const results = h.results();
	assert.equal(results.length, 3);
	assert.equal(results[0]?.tool, "write");
	assert.equal(results[0]?.isError, false);
	assert.equal(results[1]?.tool, "edit");
	assert.equal(results[1]?.isError, false);
	assert.equal(results[2]?.tool, "read");
	assert.equal(results[2]?.isError, false);
	assert.match(results[2]?.text ?? "", /hello sequential/);
});
