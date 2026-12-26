// Texts people read in the inline tool cards, steps view details, and preference controls.

import { inlineCallsPlugin } from "./plugin.ts";

const en = {
	// Preferences
	prefGroup: "Transcript",
	prefTitle: "Inline bash & script lines",
	prefHint: "How many lines of code and output to show inline for bash and codemode calls before folding.",
	prefFileTitle: "Inline edit & write lines",
	prefFileHint: "How many lines of diff or content to show inline for edit and write calls before folding.",
	prefWrapTitle: "Wrap long lines in tool previews",
	prefWrapHint:
		"On wraps long lines inside the text column; Off scrolls sideways and widens blocks when needed. Each block can be toggled.",
	prefOption: (lines: number) => `${lines} lines`,
	prefOff: "Off (scroll sideways)",
	prefOn: "On (wrap)",

	// Bash labels & summaries
	cardRan: (command: string) => `Ran ${command}`,
	cardRunning: (command: string) => `Running ${command}`,
	cardSearched: (command: string) => `Searched ${command}`,
	cardSearching: (command: string) => `Searching ${command}`,
	ranCommands: (count: number, place: "first" | "later") =>
		`${place === "first" ? "Ran" : "ran"} ${count} ${count === 1 ? "command" : "commands"}`,
	exitCode: (code: number) => `exit ${code}`,
	timedOut: "timed out",
	cardAborted: "aborted",
	terminal: "Terminal",
	fullOutput: (path: string) => `Full output: ${path}`,

	// Edit & write labels & summaries
	cardWrote: (name: string) => `Wrote ${name}`,
	cardWriting: (name: string) => `Writing ${name}`,
	cardWroteNothing: "Wrote",
	cardWritingNothing: "Writing",
	wroteFiles: (count: number, place: "first" | "later") =>
		`${place === "first" ? "Wrote" : "wrote"} ${count} ${count === 1 ? "file" : "files"}`,
	cardEdited: (name: string) => `Edited ${name}`,
	cardEditing: (name: string) => `Editing ${name}`,
	cardEditedNothing: "Edited",
	cardEditingNothing: "Editing",
	editedFiles: (count: number, place: "first" | "later") =>
		`${place === "first" ? "Edited" : "edited"} ${count} ${count === 1 ? "file" : "files"}`,
	noSuchFile: (path: string) => `No such file: ${path}`,
	noPermission: (path: string) => `Permission denied: ${path}`,
	isFolder: (path: string) => `Is a folder: ${path}`,
	changesLabel: "Changes",
	contentLabel: "Content",
	openLine: (line: number) => `Open at line ${line}`,

	// Codemode labels & summaries
	ranScript: "Ran a script",
	runningScript: "Running a script",
	ranScripts: (count: number, place: "first" | "later") =>
		`${place === "first" ? "Ran" : "ran"} ${count} ${count === 1 ? "script" : "scripts"}`,
	scriptLabel: "Script",
	outputLabel: "Output",
	errorLabel: "Error",
	inputLabel: "Input",
	scriptCalls: (count: number, failed: number) => {
		const base = `${count} ${count === 1 ? "call" : "calls"}`;
		return failed > 0 ? `${base} (${failed} failed)` : base;
	},
	scriptLines: (count: number) => `${count} ${count === 1 ? "line" : "lines"}`,
	imagesNote: (count: number) => `${count} ${count === 1 ? "image" : "images"} (open Steps to view)`,
	outputNotKept: "Output is not kept once a script finishes.",

	// Code block controls
	copy: "Copy",
	wrap: "Wrap",
	unwrap: "No wrap",
	showAll: "Show all",
	showAllLines: (total: number) => `Show all (${total} lines)`,
	showFirstLines: (shown: number) => `Show first ${shown} lines`,
	showLastLines: (shown: number) => `Show last ${shown} lines`,
	showLess: "Show less",
	showAllCalls: (total: number) => `Show all (${total} calls)`,
	showFewerCalls: (shown: number) => `Show first ${shown} calls`,
	statusCancelled: "cancelled",
	statusRunning: "running",
};

export const messages = inlineCallsPlugin.messages({
	en,
	de: {
		...en,
		prefGroup: "Verlauf",
		prefTitle: "Inline-Zeilen für Bash & Skripte",
		prefHint: "Wie viele Zeilen Code und Ausgabe für Bash- und Skript-Aufrufe direkt angezeigt werden.",
		prefFileTitle: "Inline-Zeilen für Edit & Write",
		prefFileHint: "Wie viele Zeilen Diff oder Inhalt für Edit- und Write-Aufrufe direkt angezeigt werden.",
		prefWrapTitle: "Lange Zeilen in Tool-Vorschauen umbrechen",
		prefWrapHint:
			"Ein bricht lange Zeilen in der Textspalte um; Aus scrollt seitlich und verbreitert Blöcke bei Bedarf.",
		prefOption: (lines: number) => `${lines} Zeilen`,
		prefOff: "Aus (seitlich scrollen)",
		prefOn: "Ein (umbrechen)",
		copy: "Kopieren",
		wrap: "Umbrechen",
		unwrap: "Kein Umbruch",
		showAll: "Alles anzeigen",
		showAllLines: (total: number) => `Alle anzeigen (${total} Zeilen)`,
		showFirstLines: (shown: number) => `Erste ${shown} Zeilen anzeigen`,
		showLastLines: (shown: number) => `Letzte ${shown} Zeilen anzeigen`,
		showLess: "Weniger anzeigen",
		showAllCalls: (total: number) => `Alle anzeigen (${total} Aufrufe)`,
		showFewerCalls: (shown: number) => `Erste ${shown} Aufrufe anzeigen`,
	},
});
