// Server facet for pasky.sticky-defaults:
// - Persists processed sessions in a tiny SQLite table (`SeenTable`) so each session updates defaults at most once
//   (cleaned up on permanent removal via `SessionRemoved`).
// - Serves `StickyDefaultsWorker` (admitted only for each session's own worker): reads the session's parent and
//   starting `AgentKind.model`, finds the nearest non-hidden `SessionDefaultsKind` at the parent, verifies the
//   starting person has `edit` on that defaults thing where it lives, and updates `model` via `setFields` when
//   it differs.

import {
	allow,
	bool,
	constant,
	defineFacet,
	deny,
	idOf,
	method,
	obj,
	type PersonId,
	SessionId,
	ThingsList,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { StickyDefaultsWorker } from "./contract.ts";
import { sameModelChoice } from "./logic.ts";
import { stickyDefaultsPlugin } from "./plugin.ts";

const SeenTable = stickyDefaultsPlugin.table("seen", {
	version: 1,
	columns: { session: SessionId },
	key: ["session"],
});

const SeenStore = stickyDefaultsPlugin.local("seen-store", {
	version: 1,
	params: {},
	members: {
		/** Atomically marks `session` as seen; returns `true` only on the first call for that session. */
		markOnce: method(obj({ session: SessionId }), bool()),
		/** Removes `session` when permanently deleted. */
		remove: method(obj({ session: SessionId })),
	},
});

const OWN_WORKER_ONLY = deny("sticky-defaults: a session's own worker only");

export default defineFacet((host, self) => {
	host.serve(SeenStore, (_params, own) => {
		const table = own.table(SeenTable);
		return {
			markOnce: ({ session }, ctx) =>
				own.tx(async (tx) => {
					const existing = await tx.get(table, { session });
					if (existing !== undefined) return false;
					tx.put(table, { session });
					return true;
				}, ctx),
			remove: ({ session }, ctx) =>
				own.tx(async (tx) => {
					tx.delete(table, { session });
					return null;
				}, ctx),
		};
	});

	self.contribute(SessionRemoved, async (session, ctx) => {
		const store = await ctx.get(SeenStore, {});
		try {
			await store.remove({ session }, ctx);
		} finally {
			store.release();
		}
	});

	host.serve(
		StickyDefaultsWorker,
		({ session }, _principal, _admitted, own) => {
			const store = own.get(SeenStore, {});
			const runtime = own.registry(ServerRuntime);
			return {
				sync: async ({ person }: { person: PersonId }, ctx) => {
					const isFirst = await store.markOnce({ session }, ctx);
					if (!isFirst) return { updated: false };

					const updated = await runtime.value.host.root(async (server) => {
						// 1. Read the session workspace and its parent.
						const wsRef = await server.get(Workspace, { workspace: session });
						let parent: typeof wsRef.info.value.parent;
						let kind: typeof wsRef.info.value.kind;
						try {
							({ parent, kind } = wsRef.info.value);
						} finally {
							wsRef.release();
						}
						if (kind !== SessionWorkspace.name || parent === null) return false;

						// 2. Read the session's starting model from its own AgentKind thing.
						const agentListRef = await server.get(ThingsList, {
							workspace: session,
							kind: AgentKind.name,
							from: "",
						});
						let agentRow: (typeof agentListRef.list.value.rows)[number] | undefined;
						try {
							const watched = await agentListRef.list.watch(server);
							agentRow = watched.value.rows.findLast((each) => !each.hidden && each.from === null);
							await watched.stop();
						} finally {
							agentListRef.release();
						}
						const agentId = agentRow === undefined ? undefined : idOf(AgentKind, agentRow);
						if (agentId === undefined) return false;

						const agentRef = await server.get(AgentKind.contract, { workspace: session, thing: agentId });
						let sessionModel: typeof agentRef.model.value;
						try {
							sessionModel = agentRef.model.value;
						} finally {
							agentRef.release();
						}
						if (sessionModel === null) return false;

						// 3. Find the nearest non-hidden SessionDefaultsKind at the parent workspace.
						const defaultsListRef = await server.get(ThingsList, {
							workspace: parent,
							kind: SessionDefaultsKind.name,
							from: "",
						});
						let defaultsRow: (typeof defaultsListRef.list.value.rows)[number] | undefined;
						try {
							const watched = await defaultsListRef.list.watch(server);
							defaultsRow = watched.value.rows.findLast((each) => !each.hidden);
							await watched.stop();
						} finally {
							defaultsListRef.release();
						}
						const defaultsId = defaultsRow === undefined ? undefined : idOf(SessionDefaultsKind, defaultsRow);
						if (defaultsId === undefined || defaultsRow === undefined) return false;
						const home = defaultsRow.from ?? parent;

						// 4. Verify the person who started the session has `edit` on that defaults thing where it lives
						//    (and, if inherited from an ancestor, that the chosen provider is visible there).
						const givesRef = await server.get(Gives, {
							workspace: home,
							callerKey: callerKey({ kind: "person", person, name: "" }),
						});
						let allowed = false;
						try {
							const answers = givesRef.answers.value;
							const hasEdit = answers[defaultsId]?.ticks.includes("edit") === true;
							const providerOk = home === parent || answers[sessionModel.provider] !== undefined;
							allowed = hasEdit && providerOk;
						} finally {
							givesRef.release();
						}
						if (!allowed) return false;

						// 5. Update `model` only when it actually differs from the stored default.
						const defaultsRef = await server.get(SessionDefaultsKind.contract, {
							workspace: home,
							thing: defaultsId,
						});
						try {
							const edit = withTicks(defaultsRef, "edit");
							if (edit === undefined) return false;
							const currentModel = edit.defaults.value.model;
							if (sameModelChoice(currentModel, sessionModel)) return false;
							await edit.setFields({ model: sessionModel }, server);
							return true;
						} finally {
							defaultsRef.release();
						}
					}, ctx);

					return { updated };
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(principal.kind === "worker" && principal.session === session ? allow({}) : OWN_WORKER_ONLY),
		},
	);
});
