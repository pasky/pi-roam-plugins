// Worker facet for pasky.modes:
// 1. Contributes a compact `<modes>` prompt section listing configured mode names.
// 2. Exposes Code Mode resolver tools (`pasky__modes__modes__get`, `pasky__modes__modes__list`) so agents can spawn
//    subagents or switch models by mode name in a single Code Mode turn without raw UUIDs.
// 3. Expands `@mode` mentions inline to `{ provider, model, thinking }`.

import {
	agentTool,
	arr,
	bool,
	contribute,
	defineFacet,
	described,
	type NativeWatchable,
	obj,
	opt,
	PluginError,
	type Reference,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { PromptSection } from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	type HeldThing,
	HeldThings,
	type Holding,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Availability, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { ModeColor, type ModeEntry, ModeMention, ModesKind, ModesList } from "./contract.ts";
import { findModeByName, formatModesPrompt, isInCycle } from "./logic.ts";
import { modesPlugin } from "./plugin.ts";

const READABLE: Availability = { kind: "readable" };
const UNAVAILABLE: Availability = { kind: "unavailable" };

const ModeInfoOutput = obj({
	name: str(),
	model: ModelChoice,
	color: opt(ModeColor),
	cycle: bool(),
});

const ListOutput = obj({
	modes: arr(ModeInfoOutput),
});

/** Read the current modes list from a held Modes thing reference, or empty if unreadable. */
function readModes(nearest: HeldThing<typeof ModesKind> | undefined): readonly ModeEntry[] {
	if (nearest === undefined) return [];
	const read = withTicks(nearest.ref, "read");
	return read === undefined ? [] : read.modes.value;
}

/** Read the current modes list from the worker's `HeldThings` registry (for mention expansion). */
function heldModes(holding: NativeWatchable<Holding | undefined | null>): readonly ModeEntry[] {
	const nearest = holding.value?.things.get(ModesKind.name)?.at(-1)?.ref as
		| Reference<typeof ModesKind.contract>
		| undefined;
	if (nearest === undefined) return [];
	const read = withTicks(nearest, "read");
	return read === undefined ? [] : read.modes.value;
}

/** Format a `ModeEntry` for tool output. */
function toOutput(entry: ModeEntry) {
	return {
		name: entry.name,
		model: entry.model,
		...(entry.color === undefined ? {} : { color: entry.color }),
		cycle: isInCycle(entry),
	};
}

export default defineFacet((host, self) => {
	thingHarness(self, ModesKind, (things) => {
		const nearest = things.at(-1);
		const read = nearest === undefined ? undefined : withTicks(nearest.ref, "read");
		if (nearest === undefined || read === undefined) return {};

		const section: PromptSection = {
			key: "modes",
			render: () => formatModesPrompt(readModes(nearest)),
		};

		const getTool = defineTool({
			name: agentTool(ModesKind.name, "get"),
			description:
				"Resolves a named mode preset (e.g. 'deep', 'smart', 'oracle') to its `{ provider, model, thinking }` " +
				"ModelChoice for `pi__subagents__tools__spawn`, `pi__subagents__tools__update`, or `pi__sessions__session__configure`. " +
				"Throws an error if the mode is unknown (never silently falls back).",
			parameters: obj({
				mode: described(str({ min: 1, max: 64 }), "Mode name (case-insensitive)"),
			}),
			structuredOutputSchema: ModelChoice,
			replay: "safe",
			execute: async ({ mode }) => {
				const modes = readModes(nearest);
				const found = findModeByName(modes, mode);
				if (found === undefined) {
					const available = modes.map((entry) => entry.name);
					const hint =
						available.length === 0 ? "no modes are configured" : `available modes: ${available.join(", ")}`;
					throw new PluginError(modesPlugin.id("unknown-mode"), `Unknown mode "${mode}" (${hint}).`);
				}
				return {
					output: [{ type: "text", text: JSON.stringify(found.model) }],
					structuredOutput: found.model,
				};
			},
		});

		const listTool = defineTool({
			name: agentTool(ModesKind.name, "list"),
			description:
				"Lists all configured mode presets with their names, `ModelChoice`, color, and Ctrl+Space cycle flag.",
			parameters: obj({}),
			structuredOutputSchema: ListOutput,
			replay: "safe",
			execute: async () => {
				const items = readModes(nearest).map(toOutput);
				const payload = { modes: items };
				return {
					output: [{ type: "text", text: JSON.stringify(payload) }],
					structuredOutput: payload,
				};
			},
		});

		const setTool = defineTool({
			name: agentTool(ModesKind.name, "set"),
			description:
				"Replaces the ordered mode presets on the active Modes configuration thing. Requires Edit (Admin) on that Modes thing.",
			parameters: obj({ modes: ModesList }),
			structuredOutputSchema: ListOutput,
			execute: async ({ modes }, _api, context) => {
				const edit = withTicks(nearest.ref, "edit");
				if (edit === undefined) {
					throw new PluginError(
						modesPlugin.id("forbidden"),
						"No Edit (Admin) permission on the active Modes configuration thing.",
					);
				}
				const saved = await edit.set({ modes }, context);
				const payload = { modes: saved.map(toOutput) };
				return {
					output: [{ type: "text", text: JSON.stringify(payload) }],
					structuredOutput: payload,
				};
			},
		});

		return {
			description:
				"Modes: named model + thinking presets; resolve a mode to a `ModelChoice` for subagents or session config.",
			instructions:
				"Pass the returned `{ provider, model, thinking }` object directly as `model` to `pi__subagents__tools__spawn`, `pi__subagents__tools__update`, `pi__sessions__session__make`, or `pi__sessions__session__configure`.",
			prompt: [section],
			tools: [getTool, listTool, setTool],
		};
	});

	contribute(host, modesPlugin.id("mentions"), (part) => {
		const holding = part.registry(HeldThings);
		mentionExpander(part, ModeMention, {
			ids: ({ name }) => [["name", name]],
			available: async (subject) =>
				findModeByName(heldModes(holding), subject.name) === undefined ? UNAVAILABLE : READABLE,
			expand: async (subject) => {
				const modes = heldModes(holding);
				const found = findModeByName(modes, subject.name);
				if (found === undefined) {
					const available = modes.map((entry) => entry.name);
					const reason =
						available.length === 0
							? "no modes are configured in this workspace"
							: `no mode named "${subject.name}" is configured here (available: ${available.join(", ")})`;
					return { kind: "unavailable" as const, reason };
				}
				return {
					kind: "expanded" as const,
					attributes: [
						["provider", found.model.provider],
						["model", found.model.model],
						["thinking", found.model.thinking],
					] as const,
					content: [],
				};
			},
		});
	});
});
