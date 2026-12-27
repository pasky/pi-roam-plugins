import {
	agentTool,
	type Context,
	contribute,
	defineFacet,
	forbidden,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { type Agent, admitBySessionAccess, type ExecutionEnv, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	HarnessPlugins,
	HeldThings,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import type { ModesKind } from "pasky-pi-roam-plugins/modes/contract";
import { backgroundReview } from "./background.ts";
import { ReviewArgs, ReviewControl } from "./contract.ts";
import { prepare } from "./git.ts";
import { reviewPlugin } from "./plugin.ts";
import { report, reviewer } from "./review.ts";

type Start = (conversation: ConversationKey, args: ReviewArgs, context: Context) => Promise<null>;
const Service = reviewPlugin.registry<Start, Start | undefined>("service", { version: 1 });

export default defineFacet((host) => {
	host.serve(Service, { compose: (table) => table[0]?.value });
	contribute(host, reviewPlugin.id("worker"), (self) => {
		const held = self.registry(HeldThings);
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const workspace = self.registry(WorkerRuntime).value.session;
		const models = self.get(SessionModels, { workspace, agents: "own" });

		// Use the nearest live grants, not what the harness offered at the start of the turn.
		function checkAccess() {
			const coding = held.value?.things.get(CodingToolsKind.name)?.at(-1)?.ref as
				| Reference<typeof CodingToolsKind.contract>
				| undefined;
			const subagents = held.value?.things.get(SubagentToolsKind.name)?.at(-1)?.ref as
				| Reference<typeof SubagentToolsKind.contract>
				| undefined;
			if (coding?.state.value.kind !== "live" || withTicks(coding, "use")?.disabled.value.includes("bash") !== false)
				throw forbidden("Review requires the bash coding tool.");
			if (subagents?.state.value.kind !== "live" || !withTicks(subagents, "use")?.enabled.value)
				throw forbidden("Review requires subagents to be enabled.");
		}

		async function request(args: ReviewArgs, agent: Agent, env: ExecutionEnv | undefined, context: Context) {
			if (!env) throw new Error("Review requires a working folder on an available machine.");
			if (!agent.model) throw new Error("Select a model before requesting a review.");
			const current: ModelChoice = {
				provider: agent.model.provider as ProviderId,
				model: agent.model.modelId as ModelId,
				thinking: agent.thinkingLevel,
			};
			// Optional peer: only the modes worker owns this slot. No runtime import and no competing kind part.
			const ref = held.value?.things.get("pasky.modes.modes")?.at(-1)?.ref as
				| Reference<typeof ModesKind.contract>
				| undefined;
			const modes = ref?.state.value.kind === "live" ? (withTicks(ref, "read")?.modes.value ?? []) : [];
			const worker = models.state.value.kind === "live" ? withTicks(models, "worker") : undefined;
			const rows = (await worker?.list({}, context)) ?? [];
			const available = rows.flatMap(({ provider, models }) =>
				models.map(({ model }) => ({ provider, model, thinking: "off" as const })),
			);
			const selected = reviewer(current, modes, available, args.mode);
			checkAccess();
			return prepare(env, context, args, selected);
		}

		const review = defineTool({
			name: "review",
			direct: true,
			scope: "main",
			executionMode: "sequential",
			description:
				"Ask a fresh reviewer subagent to independently critique committed Git changes and return findings. Defaults to deep (smart when already on a GPT or deep model).",
			parameters: ReviewArgs,
			execute: async (args, api, context) => {
				const prepared = await request(args, await api.agent(context), api.env, context);
				const { model } = prepared.reviewer;
				api.output(`Reviewing ${prepared.range} with ${model.model}…`);
				const result = await api.executeTool(
					agentTool(SubagentToolsKind.name, "spawn"),
					{
						name: `Review ${api.taskId}`,
						task: prepared.task,
						context: "fresh",
						model,
						tools: ["read", "bash"],
						once: true,
					},
					context,
				);
				if (result.isError)
					throw new Error(result.diagnostics.map((d) => d.message).join("; ") || "Reviewer spawn failed.");
				const answer = result.structuredOutput as { text?: string; error?: string } | undefined;
				if (!answer?.text?.trim()) throw new Error(answer?.error || "No review returned.");
				return {
					output: [{ type: "text", text: report(prepared, answer.text, answer.error) }],
					isError: !!answer.error,
				};
			},
		});
		const background = backgroundReview(harness, settings, checkAccess);
		self.contribute(HarnessPlugins, [{ name: reviewPlugin.name, tools: [review], tasks: [background] }]);
		self.contribute(Service, async (conversation, args, context) => {
			const open = await until(harness, (h) => h !== undefined, context);
			if (!open || open.closing) throw new Error("Session unavailable.");
			await open.ready(context);
			const now = settings.value;
			if (!now?.known || now.ended || conversation !== now.main)
				throw forbidden("Run Review changes from the main conversation.");
			const parent = (await open.durable.conversation(conversationId(conversation), context))!;
			const location = await open.location(conversation, context);
			const env = location && (await open.env(location, context));
			const prepared = await request(args, await parent.agent(context), env, context);
			await parent.commit(
				(tx) => tx.createTask(background, prepared, { ownership: { kind: "conversation" }, background: true }),
				context,
			);
			open.durable.resume();
			return null;
		});
	});
	host.serve(
		ReviewControl,
		({ conversation }, _principal, _admitted, self) => {
			const service = self.registry(Service);
			return {
				start: async (args, context) => {
					const start = await until(service, (s) => s !== undefined, context);
					return start!(conversation, args, context);
				},
			};
		},
		{ admit: admitBySessionAccess(ReviewControl) },
	);
});
