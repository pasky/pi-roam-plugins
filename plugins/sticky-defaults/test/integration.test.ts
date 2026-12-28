// End-to-end server + worker integration tests for pasky.sticky-defaults:
// - Updating a project's Session defaults model when a person creates a new session in that project.
// - Preserving project location/shared/opensWith and leaving Global defaults untouched.
// - Idempotency (later model changes in the same session do not overwrite defaults).
// - Permission enforcement (a person without Edit on Session defaults cannot update them).
// - Real worker `beforeRequest` hook updating Global defaults on first person turn and ignoring agent turns.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type KindName,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { StickyDefaultsWorker } from "../contract.ts";

const FAUX_MODEL_1 = "faux-1" as ModelId;
const FAUX_MODEL_THINKING = "faux-thinking" as ModelId;
const PROJECT_KIND = "pi.coding.project" as KindName;

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROVIDERS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/providers/", import.meta.url),
);

let t: TestServer;
let h: TestHarness | undefined;
let projectDir: string | undefined;

beforeEach(async () => {
	h = undefined;
	projectDir = undefined;
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		if (projectDir !== undefined) await rm(projectDir, { recursive: true, force: true });
	}
});

async function piId(server: TestServer): Promise<WorkspaceId> {
	return server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		try {
			return await things.pi({}, ctx);
		} finally {
			things.release();
		}
	}, context);
}

async function ensureGlobalDefaults(
	server: TestServer,
	by: Extract<PiRoamPrincipal, { kind: "person" }>,
	root: WorkspaceId,
	model: ModelChoice,
) {
	return server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: root, kind: SessionDefaultsKind.name, from: "" });
			let existing: (typeof list.list.value.rows)[number] | undefined;
			try {
				const matched = await until(
					list.list,
					(value) => value.rows.some((each) => !each.hidden && each.from === null),
					ctx,
				);
				existing = matched.rows.findLast((each) => !each.hidden && each.from === null);
			} finally {
				list.release();
			}

			const thing = existing === undefined ? undefined : idOf(SessionDefaultsKind, existing);
			assert.ok(thing !== undefined, "expected seeded Session defaults at Global");
			const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: root, thing });
			try {
				await withTicks(ref, "edit")!.setFields({ model }, ctx);
			} finally {
				ref.release();
			}
			return thing;
		},
		context,
		{ principal: by },
	);
}

async function readOwnDefaults(server: TestServer, workspace: WorkspaceId) {
	return server.host.root(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
		const watched = await list.list.watch(ctx);
		const row = watched.value.rows.findLast((each) => !each.hidden && each.from === null);
		await watched.stop();
		list.release();
		assert.ok(row !== undefined, `expected own Session defaults in ${workspace}`);
		const thing = idOf(SessionDefaultsKind, row);
		assert.ok(thing !== undefined);
		const ref = await ctx.get(SessionDefaultsKind.contract, { workspace, thing });
		try {
			const read = withTicks(ref, "read");
			assert.ok(read !== undefined);
			return { thing, defaults: read.defaults.value };
		} finally {
			ref.release();
		}
	}, context);
}

async function makeProject(
	server: TestServer,
	by: Extract<PiRoamPrincipal, { kind: "person" }>,
	parent: WorkspaceId,
	folder: string,
	model: ModelChoice,
): Promise<WorkspaceId> {
	return server.host.root(
		async (ctx) => {
			const ws = await ctx.get(Workspace, { workspace: parent });
			try {
				const make = withTicks(ws, "make");
				assert.ok(make !== undefined);
				const made = await make.makeWorkspace({ kind: PROJECT_KIND, name: "Demo", input: { folder, model } }, ctx);
				return made.workspace;
			} finally {
				ws.release();
			}
		},
		context,
		{ principal: by },
	);
}

async function makeSession(
	server: TestServer,
	by: Extract<PiRoamPrincipal, { kind: "person" }>,
	parent: WorkspaceId,
	model: ModelChoice,
): Promise<SessionId> {
	return server.host.root(
		async (ctx) => {
			const ws = await ctx.get(Workspace, { workspace: parent });
			try {
				const make = withTicks(ws, "make");
				assert.ok(make !== undefined);
				const made = await make.makeWorkspace({ kind: SessionWorkspace.name, name: "Chat", input: { model } }, ctx);
				return sessionOf(made.workspace);
			} finally {
				ws.release();
			}
		},
		context,
		{ principal: by },
	);
}

it("updates a project's Session defaults model on first sync while preserving folder and Global defaults", async () => {
	const me = await owner(t, context);
	const root = await piId(t);
	const provider = await testModelProvider(t, { workspace: root, by: me }, context);
	const modelA: ModelChoice = { provider, model: FAUX_MODEL_1, thinking: "off" };
	const modelB: ModelChoice = { provider, model: FAUX_MODEL_THINKING, thinking: "high" };

	// Set Global default to modelA.
	await ensureGlobalDefaults(t, me, root, modelA);

	// Create a project initialized with modelA.
	projectDir = await mkdtemp(join(tmpdir(), "pi-sticky-defaults-"));
	const project = await makeProject(t, me, root, projectDir, modelA);
	const projBefore = await readOwnDefaults(t, project);
	assert.deepEqual(projBefore.defaults.model, modelA);

	// Create a session in the project with modelB and trigger worker sync.
	const session = await makeSession(t, me, project, modelB);
	const firstRes = await t.host.root(
		async (ctx) => {
			const remote = await ctx.get(StickyDefaultsWorker, { session });
			try {
				return await remote.sync({ person: me.person }, ctx);
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: { kind: "worker", session } },
	);
	assert.deepEqual(firstRes, { updated: true });

	// Project defaults updated to modelB while preserving location/shared/opensWith; Global untouched.
	const projAfter = await readOwnDefaults(t, project);
	assert.deepEqual(projAfter.defaults.model, modelB);
	assert.deepEqual(projAfter.defaults.location, projBefore.defaults.location);
	assert.equal(projAfter.defaults.shared, projBefore.defaults.shared);
	assert.equal(projAfter.defaults.opensWith, projBefore.defaults.opensWith);

	const globalAfter = await readOwnDefaults(t, root);
	assert.deepEqual(globalAfter.defaults.model, modelA);

	// Switching the same session's model later and calling sync again is a no-op (once per session).
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden && each.from === null);
			await watched.stop();
			list.release();
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			try {
				await withTicks(agent, "configure")!.setModel({ model: modelA }, ctx);
			} finally {
				agent.release();
			}
		},
		context,
		{ principal: me },
	);

	const secondRes = await t.host.root(
		async (ctx) => {
			const remote = await ctx.get(StickyDefaultsWorker, { session });
			try {
				return await remote.sync({ person: me.person }, ctx);
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: { kind: "worker", session } },
	);
	assert.deepEqual(secondRes, { updated: false });
	assert.deepEqual((await readOwnDefaults(t, project)).defaults.model, modelB);
});

it("refuses to update defaults when the starting person lacks Edit on Session defaults", async () => {
	const me = await owner(t, context);
	const root = await piId(t);
	const guest = await person(t, { name: "Guest" }, context);
	const provider = await testModelProvider(t, { workspace: root, by: me }, context);
	const modelA: ModelChoice = { provider, model: FAUX_MODEL_1, thinking: "off" };
	const modelB: ModelChoice = { provider, model: FAUX_MODEL_THINKING, thinking: "high" };

	projectDir = await mkdtemp(join(tmpdir(), "pi-sticky-defaults-guest-"));
	const project = await makeProject(t, me, root, projectDir, modelA);
	const session = await makeSession(t, me, project, modelB);

	// Guest has no role/edit on the project's Session defaults.
	const res = await t.host.root(
		async (ctx) => {
			const remote = await ctx.get(StickyDefaultsWorker, { session });
			try {
				return await remote.sync({ person: guest.person }, ctx);
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: { kind: "worker", session } },
	);
	assert.deepEqual(res, { updated: false });
	assert.deepEqual((await readOwnDefaults(t, project)).defaults.model, modelA);
});

it("rejects calls from principals other than the session's own worker", async () => {
	const me = await owner(t, context);
	const root = await piId(t);
	const provider = await testModelProvider(t, { workspace: root, by: me }, context);
	const modelA: ModelChoice = { provider, model: FAUX_MODEL_1, thinking: "off" };
	const session = await makeSession(t, me, root, modelA);

	await assert.rejects(
		() =>
			t.host.root(
				async (ctx) => {
					const remote = await ctx.get(StickyDefaultsWorker, { session });
					remote.release();
				},
				context,
				{ principal: me },
			),
		/own worker only/i,
	);
});

it("updates Session defaults automatically via the worker hook on a new person-started session", async () => {
	const me = await owner(t, context);
	const root = await piId(t);
	// Make a provider at Global so the session's model is visible at Global too.
	const globalProvider = await testModelProvider(t, { workspace: root, by: me }, context);
	const oldModel: ModelChoice = { provider: globalProvider, model: FAUX_MODEL_1, thinking: "off" };
	const globalThing = await ensureGlobalDefaults(t, me, root, oldModel);

	// Start a real session worker right below Pi using `settings: "agent thing"`.
	h = await testHarness(t, { plugins: [ROOT, PROVIDERS], settings: "agent thing" }, context);

	// Switch the session's AgentKind model to a different model+thinking BEFORE its first turn.
	const newModel: ModelChoice = { provider: globalProvider, model: FAUX_MODEL_THINKING, thinking: "high" };
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: h!.session, kind: AgentKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const row = watched.value.rows.findLast((each) => !each.hidden && each.from === null);
			await watched.stop();
			list.release();
			const agent = await ctx.get(AgentKind.contract, { workspace: h!.session, thing: idOf(AgentKind, row!)! });
			try {
				await withTicks(agent, "configure")!.setModel({ model: newModel }, ctx);
			} finally {
				agent.release();
			}
		},
		context,
		{ principal: me },
	);

	h.respond([fauxAssistantMessage([fauxText("Hello!")])]);
	const res = await h.ask("Hi there", context);
	assert.equal(res.status, "done");

	// Wait for the non-blocking sync RPC to update Global's Session defaults to `newModel`.
	await t.host.root(async (ctx) => {
		const ref = await ctx.get(SessionDefaultsKind.contract, {
			workspace: root,
			thing: globalThing,
		});
		try {
			const read = withTicks(ref, "read");
			assert.ok(read !== undefined);
			await until(
				read.defaults,
				(d) =>
					d.model?.provider === newModel.provider &&
					d.model?.model === newModel.model &&
					d.model?.thinking === newModel.thinking,
				ctx,
			);
		} finally {
			ref.release();
		}
	}, context);

	assert.deepEqual(
		h.errors.filter(({ kind }) => !kind.startsWith("registry_")),
		[],
	);
});
