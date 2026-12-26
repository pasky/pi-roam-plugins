// Words, script extraction, and output cleanup for codemode tool calls.

import type { CardCall, StepCode, ToolCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { callFailed } from "./coding-words.ts";
import { messages } from "./messages.ts";

/** Code mode's tool name. */
export const CODEMODE_TOOL = "codemode";

/** The header Durable's code mode puts first in a script's result. */
const HEADER = /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:(?:\n\n?|$)/;

/** Where code mode's account of a failure starts in a failed script's result. */
const SCRIPT_ERROR = "\nScript error:\n";

/** The script source from a call's `code` argument. */
export function scriptOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { code } = call.args.value;
	return typeof code === "string" ? code : undefined;
}

/** What a script is for: its first non-empty line when it is a comment (`// …`). */
function purpose(call: CardCall): string | undefined {
	const first = scriptOf(call)
		?.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
	return first?.startsWith("//") ? first.replace(/^\/\/\s*/, "") : undefined;
}

/** Why a script failed: the first line of code mode's error. */
function scriptError(call: ToolCall): string | undefined {
	const at = call.output.lastIndexOf(SCRIPT_ERROR);
	if (at === -1) return undefined;
	return call.output
		.slice(at + SCRIPT_ERROR.length)
		.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
}

/** What a call gave back: its own output, or error diagnostics if it failed without output. */
export function shownOutput(call: ToolCall): string {
	const own = call.output.trimEnd();
	if (own !== "" || !callFailed(call.status)) return own;
	return call.diagnostics
		.filter((each) => each.severity === "error")
		.map((each) => each.message)
		.join("\n");
}

/** A script's output with Durable's header stripped; null when empty. */
export function scriptOutput(call: ToolCall): StepCode | null {
	const text = shownOutput(call).replace(HEADER, "").trimEnd();
	return text === "" ? null : { code: text };
}

/** Number of lines in a script, used as a quiet header extra. */
function lineCountOf(call: CardCall): number {
	const code = scriptOf(call);
	if (code === undefined || code.trim() === "") return 0;
	return (code.endsWith("\n") ? code.slice(0, -1) : code).split("\n").length;
}

/** First short string argument of a nested call (for compact display). */
const SHORT = 80;
export function shortArgument(call: CardCall): string | undefined {
	if (call.args.kind === "cut") return undefined;
	return Object.values(call.args.value).find(
		(value): value is string => typeof value === "string" && value.trim() !== "" && value.length <= SHORT,
	);
}

/** Code mode's card words. */
export const codemodeWords: Pick<ToolCard, "describe" | "running" | "summary" | "description" | "input"> = {
	describe: (call) => {
		const lines = lineCountOf(call);
		return {
			kind: "script",
			verb: messages.message("ranScript"),
			...(lines > 0 ? { extra: messages.message("scriptLines", lines) } : {}),
		};
	},
	description: (call) => (call.status === "error" ? scriptError(call) : undefined) ?? purpose(call),
	running: (call) => {
		const lines = lineCountOf(call);
		return {
			kind: "script",
			verb: messages.message("runningScript"),
			...(lines > 0 ? { extra: messages.message("scriptLines", lines) } : {}),
		};
	},
	summary: (count, place) => ({ message: messages.message("ranScripts", count, place), count }),
	input: (call) => {
		const code = scriptOf(call);
		return code === undefined ? null : { code, language: "javascript" };
	},
};
