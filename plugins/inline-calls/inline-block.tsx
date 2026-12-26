// Reusable code block for inline tool call previews and Steps view details.
// Defaults to nowrap (horizontal scroll) with an optional per-block / global Wrap toggle.

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { CodeText, ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { type OutputPart, outputParts } from "./coding-words.ts";
import { WrapLines } from "./contract.ts";
import { type DiffForm, DiffLines } from "./diff-lines.tsx";
import styles from "./inline-block.module.css";
import { messages } from "./messages.ts";

/** Characters per visual line used to detect wrapped overflow when wrapping is enabled. */
const CHARS_PER_LINE = 90;

/** Hard cap on characters rendered while collapsed in wrap mode so huge single-line outputs stay fast. */
const SLICE_CHARS_PER_LINE = 160;

/** Line length above which we offer the per-block Wrap toggle. */
const LONG_LINE_THRESHOLD = 72;

/** Line length above which a nowrap block actually needs wider room than the standard 832px column. */
const WIDE_LINE_THRESHOLD = 88;

export type InlineCodeBlockProps = {
	/** Optional section label (e.g. "Script", "Output"); omit for compact blocks. */
	readonly label?: ReactNode;
	/** Optional metadata at the right side of the header (e.g. duration). */
	readonly meta?: ReactNode;
	/** The code, diff, or output body (may be empty if `prompt` is shown alone). */
	readonly code: string;
	/** Syntax highlighting language (`javascript`, `json`, etc.); omit for plain/linked text. */
	readonly language?: string;
	/** Render `code` as a colorized diff (`numbered` or `signed`). */
	readonly diff?: DiffForm;
	/** File path for linking line numbers in a numbered diff (requires `FileLinks` ancestor). */
	readonly file?: string;
	/** Link `file:line` references inside plain output (requires `FileLinks` ancestor). */
	readonly linkPaths?: boolean;
	/** Highlight the block in error styling. */
	readonly error?: boolean;
	/** Keep the start (scripts/diffs/files/outputs) or end (bash output) when folded. */
	readonly keep: "start" | "end";
	/** Max lines shown before folding. */
	readonly limit: number;
	/** Optional shell prompt line(s) rendered above `code` with a `$ ` prefix. */
	readonly prompt?: string;
	/** Text copied by the Copy button (defaults to `code`). */
	readonly copy?: string;
};

/** Splits text into lines; a trailing newline ends the last line rather than starting an empty one. */
export function linesOf(text: string): readonly string[] {
	if (text === "") return [];
	return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

/** A compact, expandable code/diff/output block with nowrap default, optional wrap toggle, and file:line linking. */
export function InlineCodeBlock(props: InlineCodeBlockProps) {
	const { label, meta, code, language, diff, file, linkPaths = false, error, keep, limit, prompt, copy } = props;
	const { t } = useMessages(messages);
	const [defaultWrap] = usePreference(WrapLines);
	const [open, setOpen] = useState(false);
	const [wrapOverride, setWrapOverride] = useState<boolean | undefined>(undefined);
	const wrapped = wrapOverride ?? defaultWrap === "on";

	const lines = useMemo(() => linesOf(code), [code]);
	const promptLines = useMemo(() => (prompt === undefined ? [] : linesOf(prompt)), [prompt]);

	const maxLineLength = useMemo(() => {
		let longest = 0;
		for (const line of promptLines) if (line.length + 2 > longest) longest = line.length + 2;
		for (const line of lines) if (line.length > longest) longest = line.length;
		return longest;
	}, [promptLines, lines]);

	const hasLongLine = maxLineLength > LONG_LINE_THRESHOLD;

	const promptCutByLines = promptLines.length > limit;
	const promptCutByChars = wrapped && prompt !== undefined && prompt.length > limit * CHARS_PER_LINE;
	const promptCut = promptCutByLines || promptCutByChars;

	const codeCutByLines = lines.length > limit;
	const codeCutByChars = wrapped && diff === undefined && code.length > limit * CHARS_PER_LINE;
	const codeCut = codeCutByLines || codeCutByChars;

	const anyCut = promptCut || codeCut;
	const showWrapToggle = hasLongLine || wrapOverride !== undefined;

	const drawnPrompt = useMemo(() => {
		if (prompt === undefined) return undefined;
		if (open || !promptCut) return prompt;
		const sliced = promptCutByLines ? promptLines.slice(0, limit).join("\n") : prompt;
		if (!wrapped) return sliced;
		const maxChars = limit * SLICE_CHARS_PER_LINE;
		return sliced.length > maxChars ? `${sliced.slice(0, maxChars)}…` : sliced;
	}, [prompt, open, promptCut, promptCutByLines, promptLines, limit, wrapped]);

	const drawnLines = useMemo(() => {
		if (open || !codeCutByLines) return lines;
		return keep === "start" ? lines.slice(0, limit) : lines.slice(-limit);
	}, [open, codeCutByLines, lines, keep, limit]);

	const visibleMaxLineLength = useMemo(() => {
		let longest = 0;
		if (drawnPrompt !== undefined) {
			for (const line of linesOf(drawnPrompt)) if (line.length + 2 > longest) longest = line.length + 2;
		}
		for (const line of drawnLines) if (line.length > longest) longest = line.length;
		return longest;
	}, [drawnPrompt, drawnLines]);

	const needsWide = !wrapped && visibleMaxLineLength > WIDE_LINE_THRESHOLD;

	const drawnCode = useMemo(() => {
		if (code === "") return "";
		if (open || !codeCut) return code;
		const sliced = codeCutByLines ? drawnLines.join("\n") : code;
		if (!wrapped) return sliced;
		const maxChars = limit * SLICE_CHARS_PER_LINE;
		if (sliced.length <= maxChars) return sliced;
		return keep === "start" ? `${sliced.slice(0, maxChars)}…` : `…${sliced.slice(-maxChars)}`;
	}, [code, open, codeCut, codeCutByLines, drawnLines, keep, limit, wrapped]);

	const copyValue = copy ?? code;
	const cssVars = { "--inline-lines": limit } as CSSProperties;
	const hasHeader = label !== undefined || meta !== undefined;

	const toggleLabel = open
		? codeCutByLines
			? t(keep === "end" ? "showLastLines" : "showFirstLines", limit)
			: t("showLess")
		: codeCutByLines
			? t("showAllLines", lines.length)
			: promptCutByLines
				? t("showAllLines", promptLines.length)
				: t("showAll");

	return (
		<section
			className={styles.section}
			style={cssVars}
			data-inline-block={keep}
			data-inline-wide={needsWide ? "" : undefined}
			data-inline-error={error === true ? "" : undefined}
		>
			{hasHeader ? (
				<span className={styles.head}>
					<span className={styles.label}>{label}</span>
					{meta !== undefined ? <span className={styles.meta}>{meta}</span> : null}
					<CopyButton value={copyValue} aria-label={t("copy")} density="compact" />
				</span>
			) : null}
			<CodeSnippet
				className={styles.snippet}
				actions={hasHeader ? undefined : <CopyButton value={copyValue} aria-label={t("copy")} density="compact" />}
				data-language={diff === undefined ? language : "diff"}
				data-keep={keep}
				data-wrap={wrapped ? "on" : "off"}
				data-inline-state={open ? "open" : codeCut ? "cut" : "whole"}
			>
				{drawnPrompt === undefined ? null : (
					<span
						className={promptCut && !open ? `${styles.prompt} ${styles.promptCut}` : styles.prompt}
						data-inline-prompt=""
					>
						<span className={styles.sign} aria-hidden="true">
							{"$ "}
						</span>
						<CodeText code={drawnPrompt} language="bash" />
					</span>
				)}
				{drawnCode === "" ? null : (
					<span className={styles.lines} data-inline-lines="">
						{diff !== undefined ? (
							<DiffLines lines={drawnLines} form={diff} language={language} file={file} />
						) : language !== undefined ? (
							<CodeText code={drawnCode} language={language} />
						) : linkPaths ? (
							<LinkedCode code={drawnCode} />
						) : (
							<CodeText code={drawnCode} language={undefined} />
						)}
					</span>
				)}
			</CodeSnippet>
			{anyCut || showWrapToggle ? (
				<div className={styles.controls}>
					{anyCut ? (
						<Button
							className={styles.toggle}
							hierarchy="tertiary"
							density="compact"
							iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
							aria-expanded={open}
							onClick={() => setOpen(!open)}
						>
							{toggleLabel}
						</Button>
					) : null}
					{showWrapToggle ? (
						<Button
							className={styles.toggle}
							hierarchy="tertiary"
							density="compact"
							aria-pressed={wrapped}
							onClick={() => setWrapOverride(!wrapped)}
						>
							{wrapped ? t("unwrap") : t("wrap")}
						</Button>
					) : null}
				</div>
			) : null}
		</section>
	);
}

/** Plain text with `file:line` references linked via `FileLinks`. */
function LinkedCode({ code }: { readonly code: string }) {
	const parts = useMemo(() => outputParts(code), [code]);
	if (parts.length === 1 && parts[0]?.kind === "words") return <CodeText code={code} language={undefined} />;
	return parts.map((part, index) =>
		part.kind === "words" ? (
			part.text
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: static parts of one text in order.
			<PathAtLine key={index} part={part} />
		),
	);
}

function PathAtLine({ part }: { readonly part: Extract<OutputPart, { kind: "path" }> }) {
	const open = useFileLink(part.path);
	if (open === undefined) return part.text;
	return (
		<button
			className={styles.pathLink}
			data-inline-path={part.path}
			onClick={(event) => open(part.line, event.currentTarget)}
			type="button"
		>
			{part.text}
		</button>
	);
}
