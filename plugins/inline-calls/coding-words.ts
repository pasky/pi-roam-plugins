// Words, error extraction, diff extraction, and file:line path parsing for bash, edit, and write tool calls.

import { lastName, type MessageData } from "@earendil-works/pi-roam/v1";
import { codeLanguage } from "@earendil-works/pi-roam/v1/web";
import type {
	CallStatus,
	CardCall,
	Label,
	StepCode,
	ToolCall,
	ToolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import type { DiffForm } from "./diff-lines.tsx";
import { messages } from "./messages.ts";

/** Whether a call failed: an error, or cut by a restart. */
export function callFailed(status: CallStatus): boolean {
	return status === "error" || status === "interrupted";
}

/** Commands that search: they read as "Searched". */
const SEARCH = /^\s*(rg|grep|egrep|fgrep|find|fd|ag|ack)(\s|$)/;

/** Durable's bash's words for a nonzero exit, timeout, and abort. */
const EXITED = /Command exited with code (\d+)/;
const KEPT_EXIT = /^Command exited with code (\d+)$/;
const TIMED_OUT = /^Command timed out\b/m;
const ABORTED = /^Command aborted\b/m;

/** The words before the path in Durable's `full_output` diagnostic. */
export const FULL_OUTPUT = /^Full output:\s*/;

const FILE_ERRORS: readonly { readonly match: RegExp; readonly key: "noSuchFile" | "noPermission" | "isFolder" }[] = [
	{ match: /^ENOENT:|\bError code: not_found\.$/, key: "noSuchFile" },
	{ match: /^E(ACCES|PERM):|\bError code: permission_denied\.$/, key: "noPermission" },
	{ match: /^EISDIR:|\bError code: is_directory\.$/, key: "isFolder" },
];

/** A command's text: its `command` argument. */
export function commandOf(call: CardCall): string {
	return stringArg(call, "command") ?? "";
}

/** The file a write or edit acts on. */
export function targetOf(call: CardCall): string | undefined {
	const path = call.subject === undefined ? stringArg(call, "path") : call.subject?.path;
	return typeof path === "string" && path !== "" ? path : undefined;
}

function stringArg(call: CardCall, name: string): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[name];
	return typeof value === "string" ? value : undefined;
}

function fileLanguage(path: string | undefined): string | undefined {
	return path === undefined ? undefined : codeLanguage(path);
}

function firstLine(text: string): string | undefined {
	return text
		.split("\n")
		.find((line) => line.trim() !== "")
		?.trim();
}

function lastLine(text: string): string | undefined {
	return text
		.split("\n")
		.findLast((line) => line.trim() !== "")
		?.trim();
}

function keptError(call: ToolCall): string | undefined {
	return callFailed(call.status) && call.diagnostics.length === 0 && call.output !== "" ? call.output : undefined;
}

/** Why a failed command failed, when its exit code doesn't say it. */
export function commandErrors(call: ToolCall): string | undefined {
	if (!callFailed(call.status)) return undefined;
	const errors = call.diagnostics.filter((each) => each.severity === "error" && each.code !== "exit_code");
	return errors.length === 0 ? undefined : errors.map((each) => each.message).join("\n");
}

function failureLine(call: ToolCall): string | undefined {
	if (!callFailed(call.status)) return undefined;
	return (
		firstLine(call.output) ?? firstLine(call.diagnostics.findLast((each) => each.severity === "error")?.message ?? "")
	);
}

function fileFailure(call: ToolCall, path: string | undefined): MessageData | string | undefined {
	const line = failureLine(call);
	const error = call.diagnostics.findLast((each) => each.severity === "error")?.message.trim();
	if (line === undefined || error === undefined || path === undefined) return line;
	const known = FILE_ERRORS.find((each) => each.match.test(error));
	return known === undefined ? line : messages.message(known.key, path);
}

function commandLabel(
	command: string,
	verb: "cardRan" | "cardRunning",
	search: "cardSearched" | "cardSearching",
): Label {
	return SEARCH.test(command)
		? { kind: "search", verb: messages.message(search, command), object: command }
		: { kind: "command", verb: messages.message(verb, command), object: command };
}

function fileLabel(
	path: string | undefined,
	verb: "cardWrote" | "cardWriting" | "cardEdited" | "cardEditing",
	unnamed: "cardWroteNothing" | "cardWritingNothing" | "cardEditedNothing" | "cardEditingNothing",
): Label {
	const name = path === undefined ? undefined : lastName(path) || undefined;
	return name === undefined
		? { kind: "edit", verb: messages.message(unnamed) }
		: { kind: "edit", verb: messages.message(verb, name), object: name };
}

/** A failed call's error: its own output as written, else Durable's error diagnostics. */
export function errorText(call: ToolCall): string | undefined {
	if (!callFailed(call.status)) return undefined;
	if (call.output !== "") return call.output;
	const errors = call.diagnostics.filter((each) => each.severity === "error").map((each) => each.message);
	return errors.length === 0 ? undefined : errors.join("\n");
}

/** A write's content in the file's language; undefined without content. */
export function writtenContent(call: ToolCall): StepCode | undefined {
	const content = stringArg(call, "content");
	if (content === undefined) return undefined;
	const language = fileLanguage(targetOf(call));
	return language === undefined ? { code: content } : { code: content, language };
}

/** An edit's changes: code, optional diff form, and file language. */
export type Changes = StepCode & { readonly diff?: DiffForm };

type Replacement = { readonly oldText: string; readonly newText: string };

/** An edit's changes: Durable's numbered diff once done, else requested replacements as a signed diff. */
export function editChanges(call: ToolCall): Changes | undefined {
	const language = fileLanguage(targetOf(call));
	const changed = changedOf(call);
	if (changed !== undefined)
		return { code: changed, diff: "numbered", ...(language === undefined ? {} : { language }) };
	const edits = editsOf(call);
	if (edits.length > 0)
		return { code: edits.map(diffOf).join("\n"), diff: "signed", ...(language === undefined ? {} : { language }) };
	if (call.args.kind === "cut") return { code: call.args.text };
	return Object.keys(call.args.value).length === 0
		? undefined
		: { code: JSON.stringify(call.args.value, null, 2), language: "json" };
}

function changedOf(call: ToolCall): string | undefined {
	const { details } = call;
	if (call.status !== "done" || typeof details !== "object" || details === null || Array.isArray(details))
		return undefined;
	const { diff } = details;
	return typeof diff === "string" && diff !== "" ? diff : undefined;
}

function editsOf(call: ToolCall): readonly Replacement[] {
	if (call.args.kind !== "object") return [];
	const { edits, oldText, newText } = call.args.value;
	const given = typeof edits === "string" ? parsed(edits) : edits;
	const listed: readonly unknown[] = Array.isArray(given) ? given : given === undefined ? [] : [given];
	return [...listed, { oldText, newText }].flatMap((edit) => {
		if (typeof edit !== "object" || edit === null || Array.isArray(edit)) return [];
		const { oldText: before, newText: after } = edit as { readonly oldText?: unknown; readonly newText?: unknown };
		return typeof before === "string" && typeof after === "string" ? [{ oldText: before, newText: after }] : [];
	});
}

function parsed(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

function diffOf(edit: Replacement): string {
	const lines = (text: string, sign: string) => text.split("\n").map((line) => `${sign}${line}`);
	return ["@@", ...lines(edit.oldText, "-"), ...lines(edit.newText, "+")].join("\n");
}

/** bash's card words, matching pi.tools. */
export const bashWords: Pick<ToolCard, "describe" | "running" | "description" | "failure" | "summary"> = {
	describe: (call) => commandLabel(firstLine(commandOf(call)) ?? commandOf(call), "cardRan", "cardSearched"),
	running: (call) => commandLabel(firstLine(commandOf(call)) ?? "", "cardRunning", "cardSearching"),
	description: (call) =>
		callFailed(call.status) ? (firstLine(commandErrors(call) ?? "") ?? failureLine(call)) : lastLine(call.output),
	failure: (call) => {
		const code =
			EXITED.exec(call.diagnostics.find((each) => each.code === "exit_code")?.message ?? "")?.[1] ??
			KEPT_EXIT.exec(keptError(call) ?? "")?.[1];
		if (code !== undefined) return messages.message("exitCode", Number(code));
		const errors = commandErrors(call) ?? keptError(call) ?? "";
		if (TIMED_OUT.test(errors)) return messages.message("timedOut");
		return ABORTED.test(errors) ? messages.message("cardAborted") : undefined;
	},
	summary: (count, place) => ({ message: messages.message("ranCommands", count, place), count }),
};

/** write's card words, matching pi.tools. */
export const writeWords: Pick<ToolCard, "describe" | "running" | "description" | "file" | "summary"> = {
	describe: (call) => fileLabel(targetOf(call), "cardWrote", "cardWroteNothing"),
	running: (call) => fileLabel(targetOf(call), "cardWriting", "cardWritingNothing"),
	description: (call) => fileFailure(call, targetOf(call)) ?? targetOf(call),
	file: targetOf,
	summary: (count, place) => ({ message: messages.message("wroteFiles", count, place), count }),
};

/** edit's card words, matching pi.tools. */
export const editWords: Pick<ToolCard, "describe" | "running" | "description" | "file" | "summary"> = {
	describe: (call) => fileLabel(targetOf(call), "cardEdited", "cardEditedNothing"),
	running: (call) => fileLabel(targetOf(call), "cardEditing", "cardEditingNothing"),
	description: (call) => fileFailure(call, targetOf(call)) ?? targetOf(call),
	file: targetOf,
	summary: (count, place) => ({ message: messages.message("editedFiles", count, place), count }),
};

/** A part of terminal output: plain words or a file:line link. */
export type OutputPart =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "path"; readonly text: string; readonly path: string; readonly line: number };

const AT_LINE = /(?<![\w.~/\\@+-])((?:[A-Za-z]:[\\/])?[\w.~/\\@+-]*\w)(?::(\d+)(?::\d+)?|\((\d+)(?:,\d+)?\))/g;
const PATH_LIKE = /^(?=.*[./\\])(?=.*[A-Za-z])/;

/** Splits `output` into plain text and `file:line` segments. */
export function outputParts(output: string): readonly OutputPart[] {
	const parts: OutputPart[] = [];
	let from = 0;
	for (const found of output.matchAll(AT_LINE)) {
		const [text, path] = found;
		const line = Number(found[2] ?? found[3]);
		if (path === undefined || path.startsWith("//") || !PATH_LIKE.test(path) || line < 1) continue;
		if (found.index > from) parts.push({ kind: "words", text: output.slice(from, found.index) });
		parts.push({ kind: "path", text, path, line });
		from = found.index + text.length;
	}
	if (from < output.length || parts.length === 0) parts.push({ kind: "words", text: output.slice(from) });
	return parts;
}
