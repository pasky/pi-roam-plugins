// Texts people read in Settings → Transcript and the command palette.

import { monoProsePlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	enabledTitle: "Mono prose",
	enabledHint:
		"Render transcript messages in Niphra Mono (14.5px, 1.5 line height) with optical weights and forest/mint bold emphasis in light and dark mode.",
	headingsTitle: "Mono prose headings",
	headingsHint: "How markdown headings appear inside transcript prose when Mono prose is on.",
	headingMutedHashRule: "Muted ## + hairline rule",
	headingMutedHash: "Muted ## prefixes",
	headingClean: "Clean (no # prefixes)",
	glowTitle: "Mint phosphor glow on bold",
	glowHint: "Add a subtle phosphor micro-glow around bold emphasis in dark mode.",
	canvasTitle: "Tuned prose canvas",
	canvasHint:
		"Use a warm paper canvas in light mode (oklch(98.6% 0.005 85)) and a deeper canvas/surface in dark mode (oklch(18%)/oklch(16%)).",
	aaTitle: "Dark-mode font antialiasing",
	aaHint:
		"Apply grayscale font smoothing (-webkit-font-smoothing: antialiased) in dark mode for thinner, crisper strokes, even when Mono prose is off.",
	wideTitle: "Wide tables & code blocks",
	wideHint:
		"Let wide markdown tables and fenced code blocks in answers expand symmetrically past the text column up to the full pane width minus padding, even when Mono prose is off.",
	codeWrapTitle: "Wrap long lines in code blocks",
	codeWrapHint:
		"On wraps long lines of code blocks in answers inside the text column; Off scrolls them sideways. Each block with long lines has its own toggle beside Copy.",
	wrapLines: "Wrap lines",
	columnTitle: "Transcript column width",
	columnHint: "Maximum width of the centered conversation column (prose and composer), even when Mono prose is off.",
	columnDefault: "Default (768px)",
	columnWikipedia: "Wikipedia (960px)",
	columnWide: "Wide (1120px)",
	on: "On",
	off: "Off",
	toggleCommand: "Toggle mono prose",
} as const;

export const messages = monoProsePlugin.messages({ en });
