import assert from "node:assert/strict";
import test from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { codemodeWords, scriptOf, scriptOutput, shortArgument } from "../codemode-words.ts";
import {
	bashWords,
	commandOf,
	editChanges,
	editWords,
	outputParts,
	writeWords,
	writtenContent,
} from "../coding-words.ts";
import { computeIntraLineDiffs, pairIntraLineDiff } from "../intraline-diff.ts";

const SESSION = "00000000-0000-0000-0000-000000000000" as SessionId;

function makeCall(overrides: Partial<ToolCall>): ToolCall {
	return {
		name: "bash",
		args: { kind: "object", value: {} },
		status: "done",
		session: SESSION,
		toolCall: "call-1",
		output: "",
		images: [],
		diagnostics: [],
		...overrides,
	};
}

test("bashWords labels regular and search commands and extracts exit codes", () => {
	const regular = makeCall({
		args: { kind: "object", value: { command: "ls -la\necho hi" } },
		status: "error",
		diagnostics: [{ severity: "error", code: "exit_code", message: "Command exited with code 2" }],
	});
	assert.equal(commandOf(regular), "ls -la\necho hi");
	assert.equal(bashWords.describe?.(regular).kind, "command");
	assert.deepEqual(bashWords.failure?.(regular)?.params, [2]);

	const search = makeCall({
		args: { kind: "object", value: { command: "rg foo src/" } },
	});
	assert.equal(bashWords.describe?.(search).kind, "search");
});

test("outputParts extracts file:line links while keeping URLs plain", () => {
	const parts = outputParts("see src/app.ts:12:5 and https://example.com:8080/x");
	assert.equal(parts.length, 3);
	assert.deepEqual(parts[1], { kind: "path", text: "src/app.ts:12:5", path: "src/app.ts", line: 12 });
});

test("editChanges prefers Durable numbered diff once done and falls back to signed replacements", () => {
	const doneEdit = makeCall({
		name: "edit",
		args: { kind: "object", value: { path: "src/app.ts", edits: [{ oldText: "a", newText: "b" }] } },
		details: { diff: "-1 a\n+1 b" },
	});
	assert.equal(editWords.describe?.(doneEdit).object, "app.ts");
	assert.deepEqual(editChanges(doneEdit), { code: "-1 a\n+1 b", diff: "numbered", language: "ts" });

	const runningEdit = makeCall({
		name: "edit",
		status: "running",
		args: { kind: "object", value: { path: "src/app.ts", edits: [{ oldText: "a", newText: "b" }] } },
	});
	assert.deepEqual(editChanges(runningEdit), { code: "@@\n-a\n+b", diff: "signed", language: "ts" });
});

test("writtenContent extracts file language and content for write calls", () => {
	const call = makeCall({
		name: "write",
		args: { kind: "object", value: { path: "foo/bar.py", content: "print(1)\n" } },
	});
	assert.equal(writeWords.describe?.(call).object, "bar.py");
	assert.deepEqual(writtenContent(call), { code: "print(1)\n", language: "py" });
});

test("codemodeWords extracts script source, line count, and strips Durable header", () => {
	const call = makeCall({
		name: "codemode",
		args: { kind: "object", value: { code: "// check docs\nconst x = 1;\nreturn x;" } },
		output: "Script completed\nWall time 0.1 seconds\nOutput:\n\n42\n",
	});
	assert.equal(scriptOf(call), "// check docs\nconst x = 1;\nreturn x;");
	assert.equal(codemodeWords.description?.(call), "check docs");
	assert.deepEqual(codemodeWords.describe?.(call).extra?.params, [3]);
	assert.deepEqual(scriptOutput(call), { code: "42" });
});

test("shortArgument finds the first short non-empty string argument", () => {
	const call = makeCall({
		name: "pi__mcp__files__config",
		args: { kind: "object", value: { files: "01a2b31c-d300" } },
	});
	assert.equal(shortArgument(call), "01a2b31c-d300");
});

test("pairIntraLineDiff highlights changed words within a modified line", () => {
	const { oldSpans, newSpans } = pairIntraLineDiff("const limit = 8;", "const limit = 25;");
	assert.deepEqual(oldSpans, [{ start: 14, end: 15 }]);
	assert.deepEqual(newSpans, [{ start: 14, end: 16 }]);

	const unrelated = pairIntraLineDiff("alpha beta gamma", "12345 67890 !@#$");
	assert.deepEqual(unrelated, { oldSpans: [], newSpans: [] });
});

test("computeIntraLineDiffs pairs contiguous remove and add blocks", () => {
	const spans = computeIntraLineDiffs(
		["same", "remove", "add", "same"],
		["function f() {", "  return 1;", "  return 2;", "}"],
	);
	assert.deepEqual(spans[0], []);
	assert.deepEqual(spans[1], [{ start: 9, end: 10 }]);
	assert.deepEqual(spans[2], [{ start: 9, end: 10 }]);
	assert.deepEqual(spans[3], []);
});
