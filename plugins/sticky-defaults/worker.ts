// Worker facet for pasky.sticky-defaults:
// - Hooks `GenerationTask.beforeRequest` on the main conversation (`conversationId === 1`).
// - On the very first turn of a brand-new person-started session (no `pi.assistant` entries yet, earliest harness
//   input authored by a person), fires a non-blocking RPC to `StickyDefaultsWorker.sync` so the parent workspace's
//   nearest `Session defaults` model updates to match.

import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	type Host,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	defineExtension,
	GenerationTask,
	hook,
	ROOT_CONVERSATION_ID,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { StickyDefaultsWorker } from "./contract.ts";
import { firstPersonAuthor } from "./logic.ts";
import { stickyDefaultsPlugin } from "./plugin.ts";

const SYNC_TIMEOUT_MS = 10_000;
const INSPECT_LIMIT = 20;

async function syncDefaults(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	person: PersonId,
	isEnding: () => boolean,
): Promise<void> {
	if (isEnding()) return;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(new Error("sticky-defaults: sync timed out")), SYNC_TIMEOUT_MS);
	const bounded = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
	try {
		await host.root(async (ctx) => {
			const remote = await ctx.get(StickyDefaultsWorker, { session });
			try {
				await remote.sync({ person }, ctx);
			} finally {
				remote.release();
			}
		}, bounded);
	} catch (error) {
		if (isEnding() || (isChordError(error) && error.code === "released")) return;
		reportError("sticky-defaults: failed to sync session defaults", error, BACKGROUND_CONTEXT);
	} finally {
		clearTimeout(timer);
	}
}

export default defineFacet((host) => {
	contribute(host, stickyDefaultsPlugin.id("worker"), (part) => {
		const runtime = part.registry(WorkerRuntime);
		let checked = false;

		part.contribute(HarnessPlugins, [
			defineExtension({
				name: stickyDefaultsPlugin.id("sync"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async (_request, api, context) => {
							if (checked || api.conversationId !== ROOT_CONVERSATION_ID) return undefined;
							checked = true;
							try {
								const page = await api.entries({ order: "descending" }, INSPECT_LIMIT, undefined, context);
								const person = firstPersonAuthor(page.items, page.next !== undefined);
								if (person !== undefined) {
									void syncDefaults(
										runtime.value.host,
										runtime.value.session,
										person,
										() => runtime.value.ending,
									);
								}
							} catch (error) {
								if (!context.abortSignal?.aborted) {
									reportError("sticky-defaults: failed to inspect first turn", error, BACKGROUND_CONTEXT);
								}
							}
							return undefined;
						},
					}),
				],
			}),
		]);
	});
});
