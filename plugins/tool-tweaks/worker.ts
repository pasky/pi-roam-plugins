// Worker facet for pasky.tool-tweaks:
// 1. Wraps `read`, `edit`, and `write` with `executionMode: "sequential"` so any assistant
//    tool batch containing a file tool runs in order instead of racing (`bash`-only batches
//    remain parallel).
// 2. Wraps `pi__agent_to_agent__messages__send` so `steer` defaults to `true` (delivering at
//    the target session's next `postTools` boundary instead of waiting for its entire run to
//    finish; pass `steer: false` to explicitly queue as `followUp`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ToolRegistration } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { toolTweaksPlugin } from "./plugin.ts";

/** File tools that force their enclosing assistant tool batch to run sequentially. */
export const SEQUENTIAL_FILE_TOOLS = ["read", "edit", "write"] as const;

/** Agent-to-agent send tool whose `steer` parameter is defaulted to `true`. */
export const A2A_SEND_TOOL = "pi__agent_to_agent__messages__send";

const UPSTREAM_STEER_SENTENCE =
	"The message waits for that agent's run to end, or steers the run under way with `steer: true`.";
const WRAPPED_STEER_SENTENCE =
	"Steers the run under way by default (`steer: true`); pass `steer: false` to wait for that agent's run to end instead.";
const WRAPPED_STEER_PARAM_DOC = "true (default): into the run under way; false: wait for its run to end.";

type JsonSchema = {
	readonly properties?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
	readonly [key: string]: unknown;
};

/** Pure argument repair that defaults `steer` to `true` unless explicitly set. */
export function defaultSteerTrue(args: unknown, basePrepare?: (args: unknown) => unknown): unknown {
	const prepared = basePrepare === undefined ? args : basePrepare(args);
	if (typeof prepared !== "object" || prepared === null || Array.isArray(prepared)) return prepared;
	const record = prepared as Record<string, unknown>;
	if (record.steer !== undefined) return prepared;
	return { ...record, steer: true };
}

/** Rewrite `pi__agent_to_agent__messages__send`'s description and parameter schema to match `steer: true` default. */
export function wrapA2aSend(base: ToolRegistration): ToolRegistration {
	const baseDesc = base.description ?? "";
	const description = baseDesc.includes(UPSTREAM_STEER_SENTENCE)
		? baseDesc.replace(UPSTREAM_STEER_SENTENCE, WRAPPED_STEER_SENTENCE)
		: `${baseDesc}${baseDesc.length > 0 ? " " : ""}${WRAPPED_STEER_SENTENCE}`;

	const schema = base.parameters as JsonSchema | undefined;
	const steerProp = schema?.properties?.steer;
	const parameters =
		schema !== undefined && steerProp !== undefined
			? {
					...schema,
					properties: {
						...schema.properties,
						steer: { ...steerProp, description: WRAPPED_STEER_PARAM_DOC },
					},
				}
			: base.parameters;

	const basePrepare = base.prepareArguments?.bind(base);
	return {
		...base,
		description,
		parameters,
		prepareArguments: (args: unknown) => defaultSteerTrue(args, basePrepare) as Record<string, unknown>,
	};
}

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		{
			name: toolTweaksPlugin.name,
			wraps: [
				...SEQUENTIAL_FILE_TOOLS.map((tool) => ({
					kind: "tool" as const,
					tool,
					wrap: (base: ToolRegistration) => ({ ...base, executionMode: "sequential" as const }),
				})),
				{
					kind: "tool" as const,
					tool: A2A_SEND_TOOL,
					wrap: wrapA2aSend,
				},
			],
		},
	]);
});
