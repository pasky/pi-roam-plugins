// Server facet for pasky.session-summary:
// - Stores global summary settings (`SessionSummaryConfig`), readable by all workers and people, editable by Pi owners.
// - Stores persisted per-session summary state (`SessionSummaryState`), readable by session viewers without waking idle
//   workers, writable by the session's own worker, and performs server-side session renames via `Workspace.setName`.
// - Cleans up per-session state when a session is permanently removed (`SessionRemoved`).
// - Registers the per-person `ShowSummaryWidget` UI preference (`Preferences`).

import {
	allow,
	constant,
	defineFacet,
	deny,
	eq,
	json,
	method,
	obj,
	queries,
	query,
	SessionId,
	str,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OwnerAccess, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	DEFAULT_SUMMARY_SETTINGS,
	EMPTY_SUMMARY_STATUS,
	SessionSummaryConfig,
	SessionSummaryState,
	ShowSummaryWidget,
	SummarySettings,
	SummarySettingsPatch,
	SummaryStatus,
} from "./contract.ts";
import { sessionSummaryPlugin } from "./plugin.ts";

const CONFIG_ROW_ID = "default";

const ConfigTable = sessionSummaryPlugin.table("config", {
	version: 1,
	columns: {
		id: str(),
		settings: json(SummarySettings, { version: 1 }),
	},
	key: ["id"],
});

const StateTable = sessionSummaryPlugin.table("session-states", {
	version: 1,
	columns: {
		session: SessionId,
		status: json(SummaryStatus, { version: 1 }),
	},
	key: ["session"],
});

const ConfigStore = sessionSummaryPlugin.local("config-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(obj({ settings: SummarySettings }), { one: obj({ id: str() }) }),
		update: method(SummarySettingsPatch, SummarySettings),
	},
});

const StateStore = sessionSummaryPlugin.local("state-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(obj({ status: SummaryStatus }), { one: obj({ session: SessionId }) }),
		put: method(obj({ session: SessionId, status: SummaryStatus }), SummaryStatus),
		remove: method(obj({ session: SessionId })),
	},
});

const NO_ACCESS = deny("session-summary: no access to this session");
const OTHER_WORKER = deny("session-summary: a worker reaches no other session's state");
const NOT_ADMITTED = deny("session-summary: not admitted");

export default defineFacet((host, self) => {
	self.contribute(Preferences, [ShowSummaryWidget]);

	host.serve(ConfigStore, (_params, own) => {
		const table = own.table(ConfigTable);
		return {
			rows: own.queries(
				table,
				{ reads: ["settings"], map: ({ settings }) => ({ settings }) },
				{
					one: ({ id }: { id: string }) => query(ConfigTable).where((row) => eq(row.id, id)),
				},
			),
			update: (patch, ctx) =>
				own.tx(async (tx) => {
					const existing = await tx.get(table, { id: CONFIG_ROW_ID });
					const current = existing?.settings ?? DEFAULT_SUMMARY_SETTINGS;
					const next: SummarySettings = {
						enabled: patch.enabled ?? current.enabled,
						provider: patch.provider ?? current.provider,
						model: patch.model ?? current.model,
						debounceSeconds: patch.debounceSeconds ?? current.debounceSeconds,
						maxTokens: patch.maxTokens ?? current.maxTokens,
						resummarizeTokenThreshold: patch.resummarizeTokenThreshold ?? current.resummarizeTokenThreshold,
						respectManualRename: patch.respectManualRename ?? current.respectManualRename,
					};
					tx.put(table, { id: CONFIG_ROW_ID, settings: next });
					return next;
				}, ctx),
		};
	});

	host.serve(StateStore, (_params, own) => {
		const table = own.table(StateTable);
		return {
			rows: own.queries(
				table,
				{ reads: ["status"], map: ({ status }) => ({ status }) },
				{
					one: ({ session }: { session: SessionId }) => query(StateTable).where((row) => eq(row.session, session)),
				},
			),
			put: ({ session, status }, ctx) =>
				own.tx(async (tx) => {
					tx.put(table, { session, status });
					return status;
				}, ctx),
			remove: ({ session }, ctx) =>
				own.tx(async (tx) => {
					tx.delete(table, { session });
					return null;
				}, ctx),
		};
	});

	host.serve(
		SessionSummaryConfig,
		(_params, _principal, _admitted, own) => {
			const store = own.get(ConfigStore, {});
			const row = own.liveQuery(store.rows.one, { id: CONFIG_ROW_ID }, { first: 1 });
			return {
				settings: own.derive([row], ([{ rows }]) => rows[0]?.settings ?? DEFAULT_SUMMARY_SETTINGS),
				update: (patch, ctx) => store.update(patch, ctx),
			};
		},
		{
			admit: (_params, principal, admitSelf) => {
				if (principal.kind === "server") return constant(allow({ granted: ["edit"] }));
				if (principal.kind === "worker") return constant(allow({ granted: [] }));
				if (principal.kind === "person") {
					const owner = admitSelf.get(OwnerAccess, { callerKey: callerKey(principal) }).owner;
					return admitSelf.derive([owner], ([isOwner]) =>
						allow({ granted: isOwner ? (["edit"] as const) : ([] as const) }),
					);
				}
				return constant(NOT_ADMITTED);
			},
		},
	);

	host.serve(
		SessionSummaryState,
		({ session }, _principal, _admitted, own) => {
			const store = own.get(StateStore, {});
			const runtime = own.registry(ServerRuntime);
			const row = own.liveQuery(store.rows.one, { session }, { first: 1 });
			return {
				status: own.derive([row], ([{ rows }]) => rows[0]?.status ?? EMPTY_SUMMARY_STATUS),
				save: async ({ status, rename }, ctx) => {
					let renamed = false;
					let currentName = "";
					let nextStatus = status;

					if (rename !== undefined && rename.name.trim() !== "") {
						await runtime.value.host.root(async (server) => {
							const ref = await server.get(Workspace, { workspace: session });
							try {
								currentName = ref.info.value.name;
								const matches = rename.onlyIfMatches === undefined || currentName === rename.onlyIfMatches;
								if (matches) {
									if (currentName !== rename.name) {
										await withTicks(ref, "rename")!.setName({ name: rename.name }, server);
									}
									renamed = true;
									currentName = rename.name;
								} else {
									// Someone renamed the session manually while the summary was in flight: preserve their name.
									nextStatus = { ...status, pausedByManualRename: true };
								}
							} finally {
								ref.release();
							}
						}, ctx);
					}

					const saved = await store.put({ session, status: nextStatus }, ctx);
					return { status: saved, renamed, currentName };
				},
				clear: async ({ restoreName }, ctx) => {
					if (restoreName !== undefined && restoreName.trim() !== "") {
						await runtime.value.host.root(async (server) => {
							const ref = await server.get(Workspace, { workspace: session });
							try {
								await withTicks(ref, "rename")!.setName({ name: restoreName }, server);
							} finally {
								ref.release();
							}
						}, ctx);
					}
					await store.remove({ session }, ctx);
					return EMPTY_SUMMARY_STATUS;
				},
			};
		},
		{
			admit: ({ session }, principal, admitSelf) => {
				if (principal.kind === "server") return constant(allow({ granted: ["worker"] }));
				if (principal.kind === "worker") {
					return constant(principal.session === session ? allow({ granted: ["worker"] }) : OTHER_WORKER);
				}
				if (principal.kind === "person") {
					const access = admitSelf.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer;
					return admitSelf.derive([access], ([given]) => (given === null ? NO_ACCESS : allow({ granted: [] })));
				}
				return constant(NOT_ADMITTED);
			},
		},
	);

	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(StateStore, {})).remove({ session }, ctx);
	});
});
