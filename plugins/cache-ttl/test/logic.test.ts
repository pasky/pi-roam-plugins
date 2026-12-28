import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import type { LiveState } from "@earendil-works/pi-roam/v1/worker";
import {
	type AssistantMessage,
	type EntryId,
	type EntryRecord,
	fauxAssistantMessage,
	ROOT_CONVERSATION_ID,
	type Usage,
} from "@earendil-works/pi-roam/v1/worker";
import { baseline, cacheMiss, droppedReasoning, formatDrop, formatRemaining, lifetime } from "../logic.ts";
import { Tracker } from "../tracker.ts";

function usage(input: number, cacheRead = 0, cacheWrite = 0, output = 0): Usage {
	const cost = {
		input: input * 0.00001,
		cacheRead: cacheRead * 0.000001,
		cacheWrite: cacheWrite * 0.00002,
		output: 0,
		total: 0,
	};
	cost.total = cost.input + cost.cacheRead + cost.cacheWrite;
	return { input, cacheRead, cacheWrite, output, totalTokens: input + cacheRead + cacheWrite + output, cost };
}

const original = {
	...fauxAssistantMessage("hello"),
	provider: "anthropic",
	model: "opus",
	timestamp: 1000,
	durationMs: 20_000,
	usage: usage(0, 30_000),
};
const settings = { providerType: "anthropic", retention: "long" as const, readPerMillion: 1, warm: true };
const request = {
	provider: "provider-thing",
	model: "opus",
	settings: { ...settings, promptCache: { short: 300, long: 3600 } },
};
const agent = { model: { provider: request.provider, modelId: request.model } };
function entry(id: number, message: AssistantMessage): EntryRecord {
	return { id: id as EntryId, conversationId: ROOT_CONVERSATION_ID, kind: "pi.assistant", model: [message] };
}

it("uses explicit tiers ahead of provider defaults, with CLI fallback from long to short", () => {
	assert.equal(lifetime("opus", settings)?.seconds, 300);
	assert.equal(lifetime("opus", { ...settings, providerType: "other" }), undefined);
	assert.deepEqual(lifetime("gemini", { ...settings, promptCache: { short: 200 } }), {
		seconds: 200,
		approximate: false,
	});
	assert.equal(lifetime("opus", { ...request.settings, retention: "short" })?.seconds, 300);
	assert.deepEqual([3600000, 299999, 90001, 90000, 60001, 60000, 59000, 1200, 1].map(formatRemaining), [
		"60m",
		"5m",
		"2m",
		"1m30s",
		"1m30s",
		"1m",
		"59s",
		"2s",
		"1s",
	]);
});

it("uses start time for explicit TTL, hiding it while busy or on a different account", () => {
	const track = new Tracker();
	track.request = request;
	track.commit({ agent, live: { generation: { attempt: 1 } }, entries: [entry(1, original)] }, 25_000, ctx);
	assert.equal(track.status().countdown, undefined);
	track.commit({ live: {} }, 26_000, ctx);
	assert.deepEqual(track.status().countdown, { expires: 3_601_000, approximate: false });
	track.commit({ agent: { model: { ...agent.model, provider: "another-thing" } } }, 27_000, ctx);
	assert.equal(track.status().countdown, undefined);
	track.commit({ agent }, 28_000, ctx);
	assert.equal(track.status().countdown?.expires, 3_601_000);
});

it("resumes Gemini from the end of the last response, silently and without overwriting newer turns", () => {
	const track = new Tracker();
	const gemini = { ...original, model: "google/Gemini-3", provider: "openrouter" };
	track.seed({}, { model: { provider: "router", modelId: gemini.model } }, {});
	track.resume([entry(1, original), entry(2, gemini)], {
		provider: "router",
		model: gemini.model,
		settings: { ...settings, providerType: "openrouter" },
	});
	track.resume([entry(1, original)], request);
	assert.deepEqual(track.status(), { countdown: { expires: 201000, approximate: true }, notices: [] });
});

it("computes the overlap using actual blended input/write and read rates, excluding new tokens", () => {
	const previous = baseline({ ...original, responseModel: "opus-stable" });
	const answer = { ...original, model: "opus-stable", usage: usage(15000, 10000, 15000), timestamp: 340000 };
	assert.equal(cacheMiss(previous, answer, 100), "Cache miss after 6m idle: 20k tokens re-billed (~$0.28)");
	assert.equal(
		cacheMiss(previous, { ...answer, model: "new", usage: usage(25000) }, 2),
		"Cache miss after model switch: 25k tokens re-billed (~$0.20)",
	);
});

it("ignores missing cache evidence and noise, retains evidence through zero-usage responses, and applies both thresholds", () => {
	const uncached = { ...original, usage: usage(30000) };
	assert.equal(cacheMiss(undefined, original, 0), undefined);
	assert.equal(cacheMiss(baseline(uncached), uncached, 0), undefined);
	const previous = baseline({ ...uncached, usage: usage(0) }, baseline(uncached, baseline(original)));
	assert.equal(cacheMiss(previous, uncached, 1), "Cache miss: 30k tokens re-billed (~$0.27)");
	assert.equal(cacheMiss(previous, { ...original, usage: usage(9000) }, 1), undefined);
	assert.equal(
		cacheMiss(previous, { ...original, usage: usage(12000) }, 1),
		"Cache miss: 12k tokens re-billed (~$0.11)",
	);
	const noisy = usage(1024);
	noisy.cost.input = 1;
	assert.equal(cacheMiss(previous, { ...original, usage: noisy }, 1), undefined);
	assert.equal(cacheMiss(previous, { ...original, usage: usage(20000) }, 10), "Cache miss: 20k tokens re-billed");
});

it("counts provider transformations only, deduplicating reasons and replayed diagnostics", () => {
	const change = { type: "thinking_dropped", reason: "invalid signature" };
	const drop = droppedReasoning({
		...original,
		diagnostics: [
			{
				type: "anthropic_input_transformations",
				timestamp: 0,
				details: { transformations: [null, 1, {}, change, change, { type: "other" }] },
			},
		],
	});
	assert.equal(
		formatDrop(drop, undefined),
		"Anthropic dropped 2 thinking blocks: invalid signature (details in session)",
	);
	assert.equal(formatDrop(drop, drop), undefined);
	assert.equal(formatDrop(drop, drop && { ...drop, count: 1 }), formatDrop(drop, undefined));
	assert.equal(
		droppedReasoning({
			...original,
			diagnostics: [{ type: "other", timestamp: 0, details: { transformations: [change] } }],
		}),
		undefined,
	);
});

it("refreshes the TTL and comparison baseline only for matching, isolated one-token cache spend; sums consecutive warms", () => {
	const track = new Tracker();
	track.request = { ...request, settings: { ...request.settings, retention: "short" } };
	const key = "anthropic/opus";
	track.commit({ agent, entries: [entry(1, original)], ledger: { [key]: original.usage } }, 21_000, ctx);
	track.commit({ usageOnly: true, ledger: { [key]: usage(0, 60000, 0, 2) } }, 25_000, ctx);
	assert.deepEqual(track.status().notices, []);
	track.commit({ usageOnly: true, ledger: { [key]: usage(0, 90000, 0, 3) } }, 272_000, ctx);
	track.commit({ usageOnly: true, ledger: { [key]: usage(0, 120000, 0, 4) } }, 543_000, ctx);
	assert.equal(track.status().countdown?.expires, 843000);
	// A failed/zero-usage response must not falsely reset the TTL countdown.
	track.commit({ entries: [entry(2, { ...original, timestamp: 700000, usage: usage(0) })] }, 700_000, ctx);
	assert.equal(track.status().countdown?.expires, 843000);
	assert.deepEqual(track.status().notices, [
		{ kind: "cacheWarming", text: "Cache warmed: $0.030 (2 pings, $0.060 total)", at: 543_000 },
	]);
	track.commit({ entries: [entry(3, { ...original, timestamp: 600000, usage: usage(30000) })] }, 620000, ctx);
	assert.equal(track.status().notices.at(-1)?.text, "Cache miss: 30k tokens re-billed (~$0.27)");
});

it("totals compaction retries, never treats them as warms, and resets comparison at the head marker", () => {
	const track = new Tracker();
	track.request = request;
	const key = "anthropic/opus";
	track.commit({ agent, entries: [entry(1, original)], ledger: { [key]: original.usage } }, 21000, ctx);
	track.commit({ compaction: { id: 2, terminal: false }, ledger: { [key]: usage(0, 31000, 0, 1) } }, 31000, ctx);
	track.commit({ compaction: { id: 2, terminal: true }, ledger: { [key]: usage(2000, 31000, 0, 101) } }, 35000, ctx);
	track.commit(
		{
			entries: [
				{ id: 2 as EntryId, conversationId: ROOT_CONVERSATION_ID, kind: "pi.compaction", head: 1 as EntryId },
			],
		},
		36000,
		ctx,
	);
	assert.equal(track.status().countdown, undefined);
	track.commit({ entries: [entry(3, { ...original, usage: usage(30000) })] }, 38000, ctx);
	assert.deepEqual(track.status().notices, [
		{ kind: "compactionCosts", text: "Compaction: 3.1k tokens billed (~$0.02)", at: 35000 },
	]);
});

it("keeps run-scoped cache miss notices alive through multi-step turns and upgrades recovered TTL after resume", () => {
	const track = new Tracker();
	track.seed({}, agent, {});
	// Resume baseline immediately without model catalog, then upgrade TTL once catalog resolves.
	track.resume([entry(1, original)], undefined);
	track.applyRecoveredModel(1, request, ctx);
	assert.deepEqual(track.status().countdown, { expires: 3_601_000, approximate: false });

	// Multi-step busy run: step 1 suffers a cache miss at t=400_000, step 2 hits cache at t=470_000, run ends at t=520_000.
	const missed = { ...original, timestamp: 400_000, usage: usage(35_000, 0, 0) };
	const hit = { ...original, timestamp: 470_000, usage: usage(500, 35_000, 0) };
	track.request = request;
	track.commit({ agent, live: { generation: { attempt: 1 } }, entries: [entry(2, missed)] }, 400_000, ctx);
	assert.equal(track.status().notices.length, 1);
	assert.equal(track.status().notices[0]!.at, 400_000);
	track.commit({ live: { generation: { attempt: 1 } }, entries: [entry(3, hit)] }, 470_000, ctx);
	assert.equal(track.status().notices[0]!.at, 470_000);
	track.commit({ live: {} }, 520_000, ctx);
	assert.equal(track.status().notices[0]!.at, 520_000);
	// A subsequent run without a miss must not refresh the earlier turn's notice.
	const nextHit = { ...original, timestamp: 600_000, usage: usage(500, 35_500, 0) };
	track.commit({ live: { generation: { attempt: 1 } }, entries: [entry(4, nextHit)] }, 600_000, ctx);
	track.commit({ live: {} }, 605_000, ctx);
	assert.equal(track.status().notices[0]!.at, 520_000);
});

it("holds notices back while a tool runs, and of several warmings writes the last", () => {
	const track = new Tracker();
	const live = (status: string) => ({ tools: [{ callId: "a", name: "bash", status }] }) as unknown as LiveState;
	const miss = { kind: "cacheMisses", text: "miss", at: 1 } as const;
	const warm = (at: number) => ({ kind: "cacheWarming", text: `warm ${at}`, at }) as const;
	assert.deepEqual(track.due([miss], live("running")), []);
	assert.deepEqual(track.due([warm(2)], undefined), []);
	assert.deepEqual(track.due([warm(3)], undefined), []);
	assert.deepEqual(track.due([], live("done")), [miss, warm(3)]);
	assert.deepEqual(track.due([warm(4)], undefined), [warm(4)]);
});
