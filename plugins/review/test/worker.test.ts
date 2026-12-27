import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	PI_WORKSPACE,
	type Reference,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ModesKind } from "pasky-pi-roam-plugins/modes/contract";
import { ReviewControl } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const builtins = ["environments", "tools", "providers", "subagents", "mentions"].map((name) =>
	fileURLToPath(new URL(`../../../node_modules/@earendil-works/pi-roam/plugins/${name}/`, import.meta.url)),
);
async function setup(t: TestContext, withModes = false) {
	const dir = mkdtempSync(join(tmpdir(), "pasky-review-"));
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=Tester", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
			{ cwd: dir },
		);
	git("init", "-q");
	git("commit", "--allow-empty", "-qm", "before");
	writeFileSync(join(dir, "example"), "first change\n");
	git("add", "example");
	git("commit", "-qm", "important commit");
	writeFileSync(join(dir, "example"), "uncommitted change\n");
	const plugins = withModes ? [ROOT, fileURLToPath(new URL("../../modes/", import.meta.url))] : [ROOT];
	const server = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
	const one = await server.host.get(OneThing, { kind: ThisDevice.name }, context);
	const machine = await until(
		one.thing,
		(thing) => thing !== "",
		withAbortSignal(AbortSignal.timeout(10000), context),
	);
	const h = await testHarness(
		server,
		{
			plugins: [...plugins, ...builtins],
			settings: "agent thing",
			location: { machine: machine as MachineId, folder: dir as FolderPath },
		},
		context,
	);
	t.after(async () => {
		try {
			await h.close(context);
		} finally {
			try {
				await server.close(context);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		}
	});
	return { h, server };
}

it("runs a native one-shot subagent through the sequential tool without a modes plugin", async (t) => {
	const { h } = await setup(t);
	h.respond([
		fauxAssistantMessage([fauxToolCall("review", { prompt: "Check the example" })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Reviewer found a typo.")]),
		fauxAssistantMessage([fauxText("Read the report.")]),
	]);
	assert.equal((await h.ask("Review now", withAbortSignal(AbortSignal.timeout(20000), context))).status, "done");
	const result = h.results().find((r) => r.tool === "review");
	assert.ok(result);
	assert.equal(result.isError, false, result.text);
	assert.match(result.text, /important commit/);
	assert.match(result.text, /Check the example/);
	assert.match(result.text, /Reviewer found a typo/);
	assert.match(result.text, /reviewer="[^"\n]+\/faux-1"/);
	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);
});

it("uses held Modes for a background review and sends one attributed follow-up", async (t) => {
	const { h, server } = await setup(t, true);
	const open = await h.harness(context);
	await open.ready(context);
	const root = await open.durable.root(context);
	const provider = (await root.agent(context)).model!.provider as ProviderId;
	const thing = (await server.host.get(OneThing, { kind: ModesKind.name }, context)).thing.value;
	assert.ok(thing);
	const principal = await owner(server, context);
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ModesKind.contract, { workspace: PI_WORKSPACE, thing });
			await ref.set!(
				{ modes: [{ name: "deep", model: { provider, model: "faux-thinking" as ModelId, thinking: "high" } }] },
				ctx,
			);
		},
		context,
		{ principal },
	);
	await h.held(
		thing,
		({ ref }) => withTicks(ref as unknown as Reference<typeof ModesKind.contract>, "read")?.modes.value.length === 1,
		withAbortSignal(AbortSignal.timeout(10000), context),
	);
	const control = await h.host.get(ReviewControl, { session: h.session, conversation: ROOT_MAIN }, context);
	h.respond([
		fauxAssistantMessage([fauxText("Background findings.")]),
		fauxAssistantMessage([fauxText("Followed up.")]),
	]);
	await control.start!({ since: "HEAD~1...HEAD" }, context);
	const task = await root.commit(
		async (tx) => (await tx.scanTasks({ kind: "pasky.review.background" }, 1)).items[0],
		context,
	);
	assert.ok(task);
	const ctx = withAbortSignal(AbortSignal.timeout(20000), context);
	await open.durable.waitForTask(task.id, ctx);
	await root.waitForIdle(ctx);
	const history = JSON.stringify((await root.context(ctx)).messages);
	assert.match(history, /Background findings/);
	assert.match(history, /faux-thinking/);
	assert.match(history, /Followed up/);
	assert.equal(history.match(/<code-review /g)?.length, 1);
	const child = await root.commit(
		async (tx) => (await tx.scanConversations({ ownerTaskId: task.id }, 1)).items[0],
		context,
	);
	assert.ok(child);
	const reviewer = (await open.durable.conversation(child.id, context))!;
	const agent = await reviewer.agent(context);
	assert.equal(agent.model?.modelId, "faux-thinking");
	assert.equal(agent.thinkingLevel, "high");
	assert.equal(
		agent.tools.some(({ name }) => name === "review" || name === "write"),
		false,
	);
	const input = JSON.stringify((await reviewer.context(context)).messages);
	assert.match(input, /\+first change/);
	assert.doesNotMatch(input, /uncommitted change/);
	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);
});

it("rejects option-like refs, empty ranges and unknown modes before any subagent runs", async (t) => {
	const { h } = await setup(t);
	const control = await h.host.get(ReviewControl, { session: h.session, conversation: ROOT_MAIN }, context);
	await assert.rejects(control.start!({ since: "--output=oops" }, context), /Invalid Git ref/);
	await assert.rejects(control.start!({ since: "HEAD" }, context), /No committed changes/);
	await assert.rejects(control.start!({ mode: "not-configured" }, context), /Unknown review mode/);
	const open = await h.harness(context);
	const tasks = await open.durable.commit((tx) => tx.scanTasks({ kind: "pasky.review.background" }, 1), context);
	assert.equal(tasks.items.length, 0);
});
