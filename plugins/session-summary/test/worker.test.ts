// The worker facet in a real session worker on a faux model: an answered run is summarized, and nothing the plugin
// follows fails on the way (a held provider's `models` has no value unless followed).
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { SessionSummaryConfig, SessionSummaryState } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** The built-in providers plugin, whose worker facet serves the registry the summaries take their provider code from. */
const PROVIDERS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/providers/", import.meta.url),
);

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT, PROVIDERS, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("summarizes an answered run with the configured model", async () => {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const config = await ctx.get(SessionSummaryConfig, {});
			await config.update!({ model: "faux-1" }, ctx);
		},
		context,
		{ principal },
	);
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	assert.equal((await h.ask("Say hello.", context)).status, "done");
	const { status } = await t.host.get(SessionSummaryState, { session: h.session }, context);
	const saved = await until(
		status,
		(now) => now.summary !== "" || now.lastError !== "",
		within("the summary saved", context),
	);
	assert.equal(saved.lastError, "");
	assert.notEqual(saved.summary, "");
	// The fixture's own registry reports aside (the faux kind given twice, no mentions plugin).
	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);
});
