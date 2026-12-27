// A page call has no ToolExecutionApi. Mirror the native subagent lifecycle with a Durable background owner:
// register the fresh child on A, await its submission's settlement, and admit a single report to the original parent.
import {
	AssistantEntry,
	type RegistryValue,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, type InputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, chord, defineTask, SubmissionSettled } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { reviewPlugin } from "./plugin.ts";
import { type Request, report } from "./review.ts";

const AUTHOR: InputAuthor = { kind: "plugin", plugin: reviewPlugin.name, name: "Review changes" };
const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;

type State = { phase: "create" } | { phase: "register" | "report" | "archive"; child: ConversationId; name: string };

/** A background task survives a page close, the main conversation's Stop and worker restarts. */
export function backgroundReview(
	harness: RegistryValue<OpenHarness | undefined>,
	settings: RegistryValue<SessionSettings | null | undefined>,
	checkAccess: () => void,
) {
	return defineTask<Request, State, null>({
		name: reviewPlugin.id("background"),
		version: 1,
		initial: () => ({ phase: "create" }),
		phases: {
			create: (_task, runtime, context) =>
				runtime.commit(async (tx) => {
					const child = await tx.createConversation({ ownership: { kind: "task", taskId: runtime.taskId } });
					return {
						status: "running",
						checkpoint: { phase: "register", child: child.id, name: `Review #${child.id}` },
					};
				}, context),
			register: async (task, runtime, context) => {
				const { child, name } = task.state.checkpoint;
				const conversation = conversationKey(child);
				const { model } = task.input.reviewer;
				try {
					const open = harness.value!;
					await open.ready(context);
					checkAccess();
					const now = settings.value;
					if (!now?.known || !open.objects) throw new Error("Session unavailable.");
					// A restart between registration and admission must not add another agent.
					if (!now.conversations.has(conversation)) {
						const agent = withTicks(open.objects.agent, "spawn");
						if (!agent) throw new Error("No permission to spawn subagents.");
						await chord(
							(ctx) => agent.addAgent({ conversation, name, model, tools: ["read", "bash"] }, ctx),
							context,
						);
					}
					const applied = await until(
						settings,
						(s) => s?.known === true && s.conversations.has(conversation),
						withAbortSignal(AbortSignal.timeout(30000), context),
					);
					await open.ready(context);
					if (!applied?.known || applied.conversations.get(conversation)?.archived)
						throw new Error("Reviewer archived.");
					checkAccess();
					const target = (await runtime.conversation(child, context))!;
					const actual = await (await open.durable.conversation(child, context))!.agent(context);
					if (
						!runtime.models.getModel(model.provider, model.model) ||
						actual.model?.provider !== model.provider ||
						actual.model.modelId !== model.model
					)
						throw new Error(`Reviewer model unavailable: ${model.model}.`);
					// ready() has a deadline. An unapplied child still has its parent's full tool set.
					if (actual.tools.some(({ name }) => !["read", "bash", "codemode"].includes(name)))
						throw new Error("Reviewer tool restrictions did not apply.");
					await runtime.commit(async (tx) => {
						await target.admit(tx, {
							...inputDraft(AUTHOR, task.input.task, []),
							notify: { taskId: runtime.taskId, key: "answer" },
						});
						return {
							status: "sleeping",
							signals: [SubmissionSettled.key("answer")],
							checkpoint: { phase: "report", child, name },
						};
					}, context);
				} catch (error) {
					runtime.signal.throwIfAborted();
					const parent = (await runtime.conversation(runtime.conversationId, context))!;
					const failure = inputDraft(
						AUTHOR,
						`Review ${task.input.range} failed: ${error instanceof Error ? error.message : String(error)}`,
						[],
					);
					await runtime.commit(async (tx) => {
						await parent.admit(tx, {
							type: "write",
							entry: {
								...failure.entry,
								model: [{ role: "user", content: failure.content, timestamp: runtime.now() }],
							},
						});
						return settings.value?.known && settings.value.conversations.has(conversation)
							? { status: "running", checkpoint: { phase: "archive", child, name } }
							: DONE;
					}, context);
				}
			},
			report: async (task, runtime, context) => {
				const { child, name } = task.state.checkpoint;
				const signal = await runtime.readSignal(SubmissionSettled, "answer", context);
				if (signal?.kind !== "value" || signal.value.type !== "input")
					throw new Error("Missing review settlement.");
				const settled = signal.value;
				const parent = (await runtime.conversation(runtime.conversationId, context))!;
				await runtime.commit(async (tx) => {
					const message =
						settled.status === "done" ? (await tx.entry(AssistantEntry, settled.answer))?.model?.[0] : undefined;
					const text =
						message?.role === "assistant"
							? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("")
							: "";
					const error =
						settled.status === "done" ? (text.trim() ? undefined : "No closing message") : settled.reason;
					const author: InputAuthor = {
						kind: "subagent",
						conversation: conversationKey(child),
						name,
						outcome: !error ? "answered" : error === "aborted" ? "stopped" : "failed",
					};
					const draft = inputDraft(author, report(task.input, text, error), []);
					// Keep the report through a Stop. Never start a new main run just for a failure.
					await parent.admit(
						tx,
						error
							? {
									type: "write",
									entry: {
										...draft.entry,
										model: [{ role: "user", content: draft.content, timestamp: runtime.now() }],
									},
								}
							: { ...draft, whenBusy: "followUp" },
					);
					return { status: "running", checkpoint: { phase: "archive", child, name } };
				}, context);
			},
			archive: async (task, runtime, context) => {
				const { child } = task.state.checkpoint;
				const conversation = conversationKey(child);
				try {
					const open = harness.value;
					if (open && !open.closing) {
						await open.ready(context);
						const now = settings.value;
						const listed = now?.known ? now.conversations.get(conversation) : undefined;
						if (listed && !listed.archived && open.objects) {
							const agent = withTicks(open.objects.agent, "archive");
							if (agent) {
								await chord((ctx) => agent.archiveAgent({ conversation, archived: true }, ctx), context);
							} else {
								reportError(
									"pasky.review: finished reviewer stays listed",
									new Error(`agents lack archive permission for conversation ${conversation}`),
									context,
								);
							}
						}
					}
				} catch (error) {
					runtime.signal.throwIfAborted();
					reportError("pasky.review: failed to archive finished reviewer", error, context);
				}
				await runtime.commit(() => DONE, context);
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}
