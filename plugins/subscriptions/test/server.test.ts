import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { collectedByKey, BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import {
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	testHarness,
	testPlugin,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { CODEMODE_TOOL_NAME, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import {
	fetchAnthropicSubscriptionUsage,
	fetchCodexSubscriptionUsage,
	fetchDeepSeekUsage,
	fetchGitHubCopilotSubscriptionUsage,
	fetchMistralSubscriptionUsage,
	fetchMoonshotUsage,
	fetchOpenCodeGoSubscriptionUsage,
	fetchOpenRouterUsage,
	fetchRadiusUsage,
	fetchXaiSubscriptionUsage,
} from "../adapters.ts";
import { estimatedTimeToHitLimitSeconds, RailPanelPreference, usageWindowTiming } from "../contract.ts";
import { createSubscriptionService } from "../service.ts";
import { SubscriptionAccessError, selectSummaryWindow } from "../window-math.ts";

const preferencesStub = defineFacet((host) => {
	host.serve(Preferences, {
		compose: (entries, { report }) => collectedByKey(entries, ({ name }) => name, report),
	});
});

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}

function useDefaultGateway(t: TestContext) {
	const previous = process.env.PI_ROAM_RADIUS_GATEWAY;
	t.after(() => {
		if (previous === undefined) delete process.env.PI_ROAM_RADIUS_GATEWAY;
		else process.env.PI_ROAM_RADIUS_GATEWAY = previous;
	});
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
}

it("keeps Radius credentials on the configured HTTPS gateway and rejects invalid destinations before dispatch", async (t) => {
	useDefaultGateway(t);
	const calls: string[] = [];
	const fetcher = async (url: string, init: RequestInit) => {
		calls.push(url);
		assert.equal(init.redirect, "error");
		return jsonResponse({
			currency: "USD",
			balance: { available: 2 },
			current_period: { ends_at: "", actual_charged: 0 },
		});
	};
	for (const raw of [
		"http://gateway.example",
		"https://invalid host",
		"ftp://gateway.example",
		"https://user@radius.pi.dev",
		"https://radius.pi.dev.example",
		"https://radius.pi.dev:9443",
		"https://gateway.example:9443",
	]) {
		await assert.rejects(fetchRadiusUsage("fixture", fetcher, raw), /HTTPS Radius gateway/);
	}
	assert.equal(calls.length, 0);
	await fetchRadiusUsage("fixture", fetcher);
	process.env.PI_ROAM_RADIUS_GATEWAY = "https://gateway.example:9443";
	await assert.rejects(fetchRadiusUsage("fixture", fetcher), /HTTPS Radius gateway/);
	await fetchRadiusUsage("fixture", fetcher, "gateway.example:9443/v1");
	process.env.PI_ROAM_RADIUS_GATEWAY = "http://gateway.example:9443";
	await assert.rejects(fetchRadiusUsage("fixture", fetcher), /Configure a valid HTTPS Radius gateway/);
	process.env.PI_ROAM_RADIUS_GATEWAY = "http://localhost:9000";
	await assert.rejects(fetchRadiusUsage("fixture", fetcher, "http://localhost:9000"), /HTTPS Radius gateway/);
	assert.deepEqual(calls, ["https://radius.pi.dev/v1/billing", "https://gateway.example:9443/v1/billing"]);
});

it("normalises payloads across all eleven Pi Roam subscription and credit usage adapters", async (t) => {
	useDefaultGateway(t);
	const anthropic = await fetchAnthropicSubscriptionUsage("tok-ant", async () =>
		jsonResponse({
			five_hour: { utilization: 42, resets_at: "2026-12-23T20:00:00Z" },
			seven_day_opus: { utilization: 18, resets_at: "2026-12-28T00:00:00Z" },
			extra_usage: { is_enabled: true },
		}),
	);
	assert.equal(anthropic.windows.length, 2);
	assert.equal(anthropic.windows[0]?.limitName, "Claude");
	assert.equal(anthropic.windows[0]?.kind, "primary");
	assert.equal(anthropic.details?.[0]?.value, "On");

	const fakeJwt = `eyJhbGciOiJub25lIn0.${Buffer.from(
		JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct_123" } }),
	).toString("base64url")}.sig`;
	const codex = await fetchCodexSubscriptionUsage(fakeJwt, async (_url, init) => {
		const h = new Headers(init.headers);
		assert.equal(h.get("ChatGPT-Account-Id"), "acct_123");
		return jsonResponse({
			plan_type: "pro",
			rate_limit: {
				allowed: true,
				limit_reached: false,
				primary_window: { used_percent: 31, limit_window_seconds: 18_000, reset_at: 1_798_060_000 },
			},
			credits: { unlimited: false, balance: "120.5" },
		});
	});
	assert.equal(codex.plan, "pro");
	assert.equal(codex.windows[0]?.usedPercent, 31);
	assert.equal(codex.credits?.balance, "120.5");

	const copilot = await fetchGitHubCopilotSubscriptionUsage("gho_123", async () =>
		jsonResponse({
			login: "octocat",
			chat_enabled: true,
			organization_login_list: ["acme"],
			copilot_plan: "enterprise",
			token_based_billing: true,
			quota_reset_date_utc: "2027-01-01T00:00:00Z",
			quota_snapshots: {
				premium_interactions: {
					entitlement: 1_000_000,
					remaining: 285_825.7,
					percent_remaining: 28.5,
					credits_used: 713_133,
					overage_permitted: true,
					snapshot_id: "snap_extra_field",
				},
			},
		}),
	);
	assert.equal(copilot.plan, "enterprise");
	assert.equal(copilot.windows[0]?.usedPercent, 71.5);

	const opencode = await fetchOpenCodeGoSubscriptionUsage("oc_123", async (url, init) => {
		assert.equal(url, "https://opencode.ai/inference/go/v1/usage");
		assert.equal(new Headers(init.headers).get("Authorization"), "Bearer oc_123");
		assert.equal(init.redirect, "error");
		return jsonResponse({
			usage: {
				rolling: { status: "ok", percent: 30, resetsAt: "2026-11-21T15:00:00.000Z" },
				weekly: { status: "rate-limited", percent: 100, resetsAt: "2026-11-23T00:00:00.000Z" },
				monthly: { status: "ok", percent: 50, resetsAt: "2026-12-01T00:00:00.000Z" },
			},
		});
	});
	assert.deepEqual(
		opencode.windows.map((w) => [w.usedPercent, w.limitReached]),
		[
			[30, false],
			[100, true],
			[50, false],
		],
	);
	assert.equal(opencode.allowed, false);

	const radius = await fetchRadiusUsage("rad_123", async () =>
		jsonResponse({
			currency: "USD",
			balance: { available: 42.5 },
			current_period: { ends_at: "2027-01-01T00:00:00Z", actual_charged: 7.5 },
		}),
	);
	assert.equal(radius.balance?.available, 42.5);
	assert.equal(radius.balance?.monthSpend, 7.5);

	const xai = await fetchXaiSubscriptionUsage("xai_123", async () =>
		jsonResponse({
			subscriptionTier: "SuperGrok",
			config: {
				currentPeriod: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" },
				creditUsagePercent: 55,
				prepaidBalance: { val: 1500 },
			},
		}),
	);
	assert.equal(xai.plan, "SuperGrok");
	assert.equal(xai.windows[0]?.usedPercent, 55);
	assert.equal(xai.balance?.available, 15);

	const openrouter = await fetchOpenRouterUsage("or_123", async () =>
		jsonResponse({
			data: {
				usage: 15,
				limit: 50,
				limit_remaining: 35,
				usage_monthly: 10,
			},
		}),
	);
	assert.equal(openrouter.windows[0]?.usedPercent, 30);
	assert.equal(openrouter.balance?.available, 35);

	const deepseek = await fetchDeepSeekUsage("ds_123", async () =>
		jsonResponse({
			is_available: true,
			balance_infos: [
				{ currency: "USD", total_balance: "18.75", topped_up_balance: "20.00", granted_balance: "0.00" },
			],
		}),
	);
	assert.equal(deepseek.balance?.currency, "USD");
	assert.equal(deepseek.balance?.available, 18.75);

	const moonshot = await fetchMoonshotUsage("ms_123", async () =>
		jsonResponse({
			data: { available_balance: 32.4, cash_balance: 30.0, voucher_balance: 2.4 },
		}),
	);
	assert.equal(moonshot.balance?.currency, "USD");
	assert.equal(moonshot.balance?.available, 32.4);

	const moonshotCn = await fetchMoonshotUsage(
		"ms_cn_123",
		async (url) => {
			assert.equal(url, "https://api.moonshot.cn/v1/users/me/balance");
			return jsonResponse({ data: { available_balance: 88.0 } });
		},
		"cn",
	);
	assert.equal(moonshotCn.balance?.currency, "CNY");
	assert.equal(moonshotCn.balance?.available, 88);
});

it("reads only Mistral's beta API allowance, with no Vibe usage or credit balance", async () => {
	const api = { usage_percentage: "42.5", initial_budget: "300", reset_at: "2026-08-01T00:00:00Z", currency: "EUR" };
	const usage = await fetchMistralSubscriptionUsage("fixture-key", async (url, init) => {
		assert.equal(url, "https://api.mistral.ai/v1/billing/budget");
		assert.equal(init.redirect, "error");
		const headers = new Headers(init.headers);
		assert.equal(headers.get("Authorization"), "Bearer fixture-key");
		assert.equal(headers.has("DashboardContextAuth"), false);
		return jsonResponse({ api_budget: api, vibe_budget: { usage_percentage: "100" } });
	});
	assert.deepEqual(usage.windows, [
		{
			limitName: "API month",
			meteredFeature: null,
			kind: "primary",
			usedPercent: 42.5,
			durationSeconds: 31 * 86400,
			resetsAt: "2026-08-01T00:00:00.000Z",
			periodBasis: "calendar-month-estimate",
		},
	]);
	assert.equal(usage.allowed, null);
	assert.equal(usage.limitReached, false);
	assert.equal(usage.balance, undefined);
	const euro = new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" });
	assert.deepEqual(
		usage.details?.map(({ value }) => value),
		[euro.format(300), euro.format(127.5)],
	);
	const missingCurrency = await fetchMistralSubscriptionUsage("fixture-key", async () =>
		jsonResponse({ api_budget: { ...api, currency: null } }),
	);
	assert.equal(missingCurrency.details, undefined);
	assert.equal(missingCurrency.windows[0]?.usedPercent, 42.5);
	for (const usage_percentage of ["", false, "101", "NaN", null]) {
		await assert.rejects(
			fetchMistralSubscriptionUsage("fixture-key", async () =>
				jsonResponse({ api_budget: { ...api, usage_percentage } }),
			),
			/unrecognized/,
		);
	}
	await assert.rejects(
		fetchMistralSubscriptionUsage("fixture-key", async () => jsonResponse({ vibe_budget: api })),
		/unrecognized/,
	);
	await assert.rejects(
		fetchMistralSubscriptionUsage("fixture-key", async () => jsonResponse({}, 403)),
		SubscriptionAccessError,
	);
});

it("selects a confirmed exhausted or sooner forecast window without guessing a reset", () => {
	const at = new Date("2026-12-26T08:00:00Z");
	const after = (seconds: number) => new Date(+at + seconds * 1000).toISOString();
	const rolling = {
		limitName: "Rolling",
		meteredFeature: null,
		kind: "primary",
		usedPercent: 25,
		durationSeconds: 5 * 3600,
		resetsAt: after(4 * 3600),
	} as const;
	const weekly = { ...rolling, limitName: "Weekly", kind: "secondary", durationSeconds: 7 * 86400 } as const;
	const calm = { ...weekly, usedPercent: 50, resetsAt: after(3600) };
	const forecast = { ...weekly, usedPercent: 45, resetsAt: after(7 * 86400 - 900) };
	const exhausted = { ...weekly, usedPercent: 85, resetsAt: null, limitReached: true };
	const due = { ...exhausted, usedPercent: 100, resetsAt: after(0) };
	assert.equal(selectSummaryWindow([], at), undefined);
	assert.equal(selectSummaryWindow([calm, rolling], at), rolling);
	assert.equal(selectSummaryWindow([rolling, forecast], at), forecast);
	assert.equal(selectSummaryWindow([rolling, forecast, exhausted], at), exhausted);
	assert.equal(selectSummaryWindow([due, rolling], at), rolling);
	assert.equal(selectSummaryWindow([due], at)?.usedPercent, 100, "keeps the only reading after reset is due");
	const rounded = { ...weekly, usedPercent: 100, limitReached: false };
	assert.equal(selectSummaryWindow([rolling, rounded], at), rolling);
	assert.equal(
		estimatedTimeToHitLimitSeconds({ reported: rounded, timing: usageWindowTiming(rounded, at) }),
		Infinity,
	);
});

it("keeps a reading through transient failures but clears it on revoked usage access", async () => {
	let now = 0;
	let status = 200;
	const window = { status: "ok", percent: 25, resetsAt: "2026-12-23T21:00:00Z" };
	const poll = createSubscriptionService({
		now: () => now,
		listAccounts: async () => [
			{ providerId: "fixture" as ProviderId, provider: "opencode-go", accountName: "Fixture", token: "fake-token" },
		],
		fetcher: async () =>
			status === 200
				? jsonResponse({ usage: { rolling: window, weekly: window, monthly: window } })
				: jsonResponse({ message: "Bearer fake-token" }, status),
	});
	const refresh = async (code: number) => {
		status = code;
		now += 16000;
		const [row] = await poll(undefined, true);
		assert.ok(row);
		assert.doesNotMatch(JSON.stringify(row), /fake-token/);
		return row;
	};
	for (const denied of [401, 403]) {
		const fresh = await refresh(200);
		assert.equal(fresh.usage?.windows[0]?.usedPercent, 25);
		const stale = await refresh(503);
		assert.equal(stale.stale, true);
		assert.deepEqual(stale.usage, fresh.usage);
		const refused = await refresh(denied);
		assert.equal(refused.usage, null);
		assert.equal(refused.stale, false);
		assert.ok(refused.error);
		assert.equal((await refresh(503)).usage, null, "a transient failure cannot resurrect a refused reading");
	}
});

it("keeps the last reading when the caller that started a check leaves, and drops it once the account is gone", async () => {
	let now = 0;
	let left = false;
	const window = { status: "ok", percent: 25, resetsAt: "2026-12-23T21:00:00Z" };
	const accounts = [
		{ providerId: "fixture" as ProviderId, provider: "opencode-go" as const, accountName: "Fixture", token: "t" },
	];
	const poll = createSubscriptionService({
		now: () => now,
		listAccounts: async () => accounts,
		fetcher: async () => jsonResponse({ usage: { rolling: window, weekly: window, monthly: window } }),
	});
	await poll();
	now += 16_000;
	const first = poll(undefined, true, async () => {
		if (left) throw new Error("aborted");
		left = true;
		return accounts;
	});
	const [[joined]] = await Promise.all([poll(undefined, true), first]);
	assert.equal(joined?.usage?.windows[0]?.usedPercent, 25);
	assert.equal(joined?.stale, true);
	assert.equal((await poll(undefined, true))[0]?.stale, false);
	// Disconnected while it is being checked.
	now += 16_000;
	let asked = 0;
	assert.deepEqual(await poll(undefined, true, async () => (asked++ === 0 ? [...accounts] : [])), []);
	accounts.length = 0;
	assert.deepEqual(await poll(), []);
});

it("invalidates an explicitly refused reading even if the credential recheck does not publish", async () => {
	for (const recheck of ["revoked", "error"] as const) {
		let now = 0;
		let calls = 0;
		let check = false;
		const window = { status: "ok", percent: 25, resetsAt: "2026-12-23T21:00:00Z" };
		const poll = createSubscriptionService({
			now: () => now,
			listAccounts: async () => {
				if (check) {
					if (recheck === "error") throw new Error("Credential recheck failed");
					return [];
				}
				return [
					{
						providerId: "fixture" as ProviderId,
						provider: "opencode-go",
						accountName: "Fixture",
						token: "fake-token",
					},
				];
			},
			fetcher: async () => {
				calls++;
				if (calls === 1) return jsonResponse({ usage: { rolling: window, weekly: window, monthly: window } });
				if (calls === 2) check = true;
				return jsonResponse({}, 401);
			},
		});
		assert.equal((await poll())[0]?.usage?.windows[0]?.usedPercent, 25);
		now += 16000;
		assert.deepEqual(await poll(undefined, true), []);
		check = false;
		const [restored] = await poll();
		assert.equal(calls, 3, "automatic polling must not serve the old cached row");
		assert.equal(restored?.usage, null);
		assert.equal(restored?.stale, false);
	}
});

it("keeps ChatGPT sign-in separate from Codex usage, including on manual refresh", async () => {
	const direct = {
		providerId: "direct" as ProviderId,
		accountName: "OpenAI",
		provider: "openai",
		status: "signedIn",
		// Simulate the old resolver passing a direct token without a Codex account claim.
		token: "header.e30.signature",
	} as const;
	const codex = {
		providerId: "codex" as ProviderId,
		accountName: "OpenAI Codex",
		provider: "openai-codex",
		token: "codex-token",
		accountId: "codex-account",
	} as const;
	const requests: string[][] = [];
	const poll = createSubscriptionService({
		listAccounts: async () => [direct, codex],
		fetcher: async (url, init) => {
			const headers = new Headers(init.headers);
			const auth = headers.get("Authorization");
			requests.push([url, auth ?? "", headers.get("ChatGPT-Account-Id") ?? ""]);
			if (auth !== "Bearer codex-token") return jsonResponse({}, 401);
			return jsonResponse({ plan_type: "pro" });
		},
	});

	const [chatgpt, metered] = await poll();
	assert.equal(chatgpt?.error, null);
	assert.equal(chatgpt?.usage, null);
	assert.equal(chatgpt?.providerId, direct.providerId);
	assert.equal(metered?.usage?.plan, "pro");
	assert.deepEqual(await poll(direct.providerId, true), [chatgpt]);
	assert.deepEqual(requests, [["https://chatgpt.com/backend-api/wham/usage", "Bearer codex-token", "codex-account"]]);
	assert.ok(!JSON.stringify(chatgpt).includes(direct.token));
});

it("asks for ChatGPT sign-in only when Pi Roam requires it", async () => {
	const poll = createSubscriptionService({
		listAccounts: async () => [
			{ providerId: "direct" as ProviderId, accountName: "Work", provider: "openai", status: "signInAgain" },
		],
	});
	const [account] = await poll();
	assert.equal(account?.error, "Sign in to OpenAI again with ChatGPT.");
	assert.equal(account?.usage, null);
});

it("computes linear pacing, caches with Retry-After cooldowns, and scrubs secrets from errors", async () => {
	const timing = usageWindowTiming(
		{
			limitName: "Claude",
			meteredFeature: null,
			kind: "primary",
			usedPercent: 60,
			durationSeconds: 3600,
			resetsAt: "2026-12-23T18:00:00Z",
		},
		new Date("2026-12-23T17:30:00Z"),
	);
	assert.equal(timing.state, "active");
	if (timing.state === "active") {
		assert.equal(Math.round(timing.elapsedPercent), 50);
		assert.equal(Math.round(timing.paceDifferencePoints ?? 0), 10);
	}
	const est = estimatedTimeToHitLimitSeconds({
		reported: {
			limitName: "Claude",
			meteredFeature: null,
			kind: "primary",
			usedPercent: 60,
			durationSeconds: 3600,
			resetsAt: "2026-12-23T18:00:00Z",
		},
		timing,
	});
	assert.equal(Math.round(est), 1200);

	let clock = 1_000_000;
	let calls = 0;
	let shouldFail = false;
	const p1 = "prov-ant-1" as ProviderId;

	const poll = createSubscriptionService({
		now: () => clock,
		listAccounts: async () => [
			{
				providerId: p1,
				accountName: "Anthropic Work",
				provider: "anthropic",
				token: "secret-ant-token",
			},
		],
		fetcher: async () => {
			calls++;
			if (shouldFail) {
				return jsonResponse({ error: "rate limited Bearer secret-ant-token" }, 429, { "Retry-After": "120" });
			}
			return jsonResponse({
				five_hour: { utilization: 25, resets_at: "2026-12-23T20:00:00Z" },
			});
		},
	});

	const first = await poll();
	assert.equal(calls, 1);
	assert.equal(first[0]?.accountName, "Anthropic Work");
	assert.equal(first[0]?.stale, false);

	// Within 60s Anthropic cooldown, even manual=true returns cached result without hitting upstream
	clock += 30_000;
	await poll(undefined, true);
	assert.equal(calls, 1);

	// Past 60s cooldown, manual=true refreshes; on 429, preserves cached usage as stale and honours Retry-After
	clock += 35_000;
	shouldFail = true;
	const staleRes = await poll(undefined, true);
	assert.equal(calls, 2);
	assert.equal(staleRes[0]?.stale, true);
	assert.equal(staleRes[0]?.usage?.windows[0]?.usedPercent, 25);
	assert.ok(!staleRes[0]?.error?.includes("secret-ant-token"));
});

it("builds, loads the server facet, and executes pasky__subscriptions__pane__close in Code Mode", async (t) => {
	// Build the plugin by itself, without the catalog's other plugins or its node_modules.
	const isolated = await mkdtemp(join(tmpdir(), "subscriptions-isolated-"));
	t.after(() => rm(isolated, { recursive: true, force: true }));
	const pluginDir = join(isolated, "subscriptions");
	await cp(new URL("../", import.meta.url), pluginDir, { recursive: true });
	const tested = await testPlugin(
		pluginDir,
		{ kind: "server", stubs: [{ name: "pi.preferences", facet: preferencesStub }] },
		context,
	);
	try {
		const declared = (await tested.host.registry(Preferences, context)).value;
		assert.equal(declared.get(RailPanelPreference.name)?.value.default, true);
	} finally {
		await tested.close(context);
	}

	const server = await testServer({ plugins: [pluginDir, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
	try {
		const harness = await testHarness(server, { plugins: [pluginDir, TEST_PLACES] }, context);
		try {
			harness.respond([
				() =>
					fauxAssistantMessage(
						fauxToolCall(CODEMODE_TOOL_NAME, {
							code: `
								await tools.pasky__subscriptions__pane__open({});
								return await tools.pasky__subscriptions__pane__close({});
							`,
						}),
						{ stopReason: "toolUse" },
					),
				() => fauxAssistantMessage("Closed Subscriptions pane."),
			]);
			const sub = await harness.ask("Open and close Subscriptions pane", context);
			assert.equal(sub.status, "done");
			const result = harness.results().find(({ tool }) => tool === CODEMODE_TOOL_NAME);
			assert.ok(result);
			assert.equal(result.isError, false, result.text);
			assert.match(result.text, /"closed":\s*true/);
		} finally {
			await harness.close(context);
		}
	} finally {
		await server.close(context);
	}
});
