// Texts people read in Settings → Transcript and the command palette.

import { monoProsePlugin } from "./plugin.ts";

const en = {
	prefGroup: "Transcript",
	enabledTitle: "Mono prose",
	enabledHint:
		"Render transcript messages in Niphra Mono (14.5px, 1.5 line height) with dark-mode optical weights and mint bold emphasis.",
	headingsTitle: "Mono prose headings",
	headingsHint: "How markdown headings appear inside transcript prose when Mono prose is on.",
	headingMutedHashRule: "Muted ## + hairline rule",
	headingMutedHash: "Muted ## prefixes",
	headingClean: "Clean (no # prefixes)",
	glowTitle: "Mint phosphor glow on bold",
	glowHint: "Add a subtle phosphor micro-glow around bold emphasis in dark mode.",
	canvasTitle: "Deeper dark canvas",
	canvasHint: "Step dark-mode canvas down to oklch(18%) and surface to oklch(16%) for lower glare.",
	aaTitle: "Dark-mode font antialiasing",
	aaHint:
		"Apply grayscale font smoothing (-webkit-font-smoothing: antialiased) in dark mode for thinner, crisper strokes, even when Mono prose is off.",
	on: "On",
	off: "Off",
	toggleCommand: "Toggle mono prose",
} as const;

export const messages = monoProsePlugin.messages({ en });
