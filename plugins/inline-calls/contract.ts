// The plugin's preferences: preview line limits for command/script calls vs file diffs/writes, and line wrapping.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { inlineCallsPlugin } from "./plugin.ts";

/** Number of lines shown by default in inline bash and codemode previews. */
export type PreviewLineCount = 5 | 8 | 12 | 20;

/** Number of lines shown by default in inline edit and write previews. */
export type FilePreviewLineCount = 12 | 25 | 40 | 80;

/** The person's inline preview line limit for bash and codemode calls. */
export const PreviewLines = inlineCallsPlugin.preference<PreviewLineCount>("preview-lines", {
	version: 1,
	schema: oneOf(5, 8, 12, 20),
	default: 8,
});

/** The person's inline preview line limit for edit diffs and write contents. */
export const FilePreviewLines = inlineCallsPlugin.preference<FilePreviewLineCount>("file-preview-lines", {
	version: 1,
	schema: oneOf(12, 25, 40, 80),
	default: 25,
});

/** Whether long lines wrap by default in inline tool call previews (`"on"`: wrap; `"off"`: nowrap with horizontal scroll). */
export type WrapMode = "off" | "on";

/** Whether long lines wrap by default in inline tool call previews. */
export const WrapLines = inlineCallsPlugin.preference<WrapMode>("wrap-lines", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});
