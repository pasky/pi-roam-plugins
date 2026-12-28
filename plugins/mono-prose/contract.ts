// The plugin's preferences: enabling mono prose, heading prefix treatment, phosphor glow, and deeper dark canvas.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { monoProsePlugin } from "./plugin.ts";

/** On/off toggle shared across boolean-style preferences. */
export type ToggleMode = "off" | "on";

/** How markdown headings render inside transcript prose. */
export type HeadingStyle = "muted-hash-rule" | "muted-hash" | "clean";

/** Maximum width preset for the centered transcript column. */
export type ColumnWidth = "default" | "wikipedia" | "wide";

/** Whether transcript prose renders in Niphra Mono with dark-mode optical tuning. */
export const MonoProseEnabled = monoProsePlugin.preference<ToggleMode>("enabled", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** How headings inside transcript prose are styled when mono prose is on. */
export const MonoHeadingStyle = monoProsePlugin.preference<HeadingStyle>("heading-style", {
	version: 1,
	schema: oneOf("muted-hash-rule", "muted-hash", "clean"),
	default: "muted-hash-rule",
});

/** Whether bold spans in dark mode carry a soft mint phosphor micro-glow. */
export const MonoPhosphorGlow = monoProsePlugin.preference<ToggleMode>("phosphor-glow", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether dark mode deepens the page canvas and surface behind mono prose. */
export const MonoDarkCanvas = monoProsePlugin.preference<ToggleMode>("dark-canvas", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether dark mode applies grayscale antialiasing (`-webkit-font-smoothing: antialiased`), even when mono prose is off. */
export const MonoAntialiased = monoProsePlugin.preference<ToggleMode>("antialiased", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether wide markdown tables and fenced code blocks in answers may expand past the text column up to the pane width. */
export const MonoWideBlocks = monoProsePlugin.preference<ToggleMode>("wide-blocks", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "on",
});

/** Whether long lines in answers' code blocks wrap by default (`"off"`: they scroll sideways); each block has a toggle. */
export const MonoCodeWrap = monoProsePlugin.preference<ToggleMode>("code-wrap", {
	version: 1,
	schema: oneOf("off", "on"),
	default: "off",
});

/** Maximum width of the centered transcript column (prose and composer). */
export const MonoColumnWidth = monoProsePlugin.preference<ColumnWidth>("column-width", {
	version: 1,
	schema: oneOf("default", "wikipedia", "wide"),
	default: "wikipedia",
});
