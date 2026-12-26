// Syntax-highlighted diff lines for edit calls, with green/red line fills, intra-line word highlights, and clickable line numbers.

import type { CodeToken, HighlightedLines } from "@earendil-works/elanor-react";
import {
	type CodeColors,
	CodeLines,
	type ShownLines,
	useCodeColors,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import styles from "./inline-block.module.css";
import { computeIntraLineDiffs, type TextSpan } from "./intraline-diff.ts";
import { messages } from "./messages.ts";

/** `numbered`: Durable's display diff (`+12 text`); `signed`: requested replacements (`@@`, `-text`, `+text`). */
export type DiffForm = "numbered" | "signed";

export function DiffLines(props: {
	readonly lines: readonly string[];
	readonly form: DiffForm;
	readonly language: string | undefined;
	readonly file?: string | undefined;
}) {
	const { lines, form, language, file } = props;
	const diff = useMemo(() => diffOf(lines, form), [lines, form]);
	const [shown, setShown] = useState<ShownLines>();
	const old = useCodeColors(diff.old, language, sideShown(diff, "old", shown));
	const added = useCodeColors(diff.new, language, sideShown(diff, "new", shown));
	const colors = useMemo(() => {
		const from = shown?.from ?? 0;
		const merged: HighlightedLines[number][] = [];
		for (let index = from; index < diff.lines.length; index++) {
			const tokens = tokensOf(diff.lines[index], old, added);
			if (tokens === undefined) break;
			merged.push(tokens);
		}
		return { from, lines: merged };
	}, [diff, shown, old, added]);
	const line = useCallback(
		(index: number, content: ReactNode) => {
			const each = diff.lines[index];
			const spans = diff.spans[index];
			const lineTokens =
				index >= colors.from && index < colors.from + colors.lines.length
					? colors.lines[index - colors.from]
					: undefined;
			const rendered =
				spans !== undefined && spans.length > 0 && (each?.kind === "add" || each?.kind === "remove")
					? renderMarkedLine(diff.contents[index] ?? "", lineTokens, spans, each.kind)
					: content;
			return (
				<span className={styles.diffLine} data-diff={each?.kind}>
					{file === undefined || each?.at === undefined ? (
						each?.head
					) : (
						<LinkedHead head={each.head} at={each.at} file={file} />
					)}
					{rendered}
				</span>
			);
		},
		[diff, file, colors],
	);
	return <CodeLines lines={diff.contents} colors={colors} onShown={setShown} line={line} />;
}

/**
 * Renders a diff line's syntax-highlighted tokens (or plain text) with changed spans wrapped in `<mark>`.
 */
function renderMarkedLine(
	text: string,
	tokens: readonly CodeToken[] | undefined,
	spans: readonly TextSpan[],
	kind: "add" | "remove",
): ReactNode {
	const source: readonly CodeToken[] = tokens ?? [{ content: text }];
	const nodes: ReactNode[] = [];
	let pos = 0;
	let spanIndex = 0;
	let key = 0;

	for (const token of source) {
		let offset = 0;
		while (offset < token.content.length) {
			const abs = pos + offset;
			while (spanIndex < spans.length && spans[spanIndex]!.end <= abs) spanIndex++;
			const span = spans[spanIndex];
			const inSpan = span !== undefined && span.start <= abs && abs < span.end;
			const nextBoundary = inSpan
				? Math.min(token.content.length, span.end - pos)
				: span !== undefined && span.start > abs
					? Math.min(token.content.length, span.start - pos)
					: token.content.length;
			const slice = token.content.slice(offset, nextBoundary);
			const inner =
				token.color === undefined ? (
					slice
				) : (
					<span key={`c${key++}`} style={{ color: token.color }}>
						{slice}
					</span>
				);
			if (inSpan) {
				nodes.push(
					<mark key={`m${key++}`} className={styles.diffMark} data-diff={kind}>
						{inner}
					</mark>,
				);
			} else {
				nodes.push(inner);
			}
			offset = nextBoundary;
		}
		pos += token.content.length;
	}
	return nodes;
}

function LinkedHead(props: { readonly head: string; readonly at: number; readonly file: string }) {
	const { head, at, file } = props;
	const { t } = useMessages(messages);
	const open = useFileLink(file);
	const parts = HEAD.exec(head);
	if (open === undefined || parts === null) return head;
	const [, before, number, after] = parts;
	return (
		<>
			{before}
			<button
				aria-label={t("openLine", at)}
				className={styles.lineLink}
				data-inline-line={at}
				onClick={(event) => open(at, event.currentTarget)}
				type="button"
			>
				{number}
			</button>
			{after}
		</>
	);
}

const HEAD = /^([+\- ] *)(\d+)( )$/;
const NUMBERED = /^([+\- ])( *\d+ )(.*)$/s;
const SIGNED = /^([+-])()(.*)$/s;

type DiffLine = {
	readonly kind: "add" | "remove" | "hunk" | "same";
	readonly head: string;
	readonly at?: number;
	readonly old?: number;
	readonly new?: number;
	readonly plain?: HighlightedLines[number];
};

type Diff = {
	readonly lines: readonly DiffLine[];
	readonly contents: readonly string[];
	readonly spans: readonly (readonly TextSpan[])[];
	readonly old: string;
	readonly new: string;
};

function diffOf(lines: readonly string[], form: DiffForm): Diff {
	const read: DiffLine[] = [];
	const contents: string[] = [];
	const old: string[] = [];
	const added: string[] = [];
	let moved = 0;
	for (const text of lines) {
		const parts = form === "numbered" ? NUMBERED.exec(text) : SIGNED.exec(text);
		const sign = parts?.[1];
		const code = parts?.[3] ?? text;
		const head = parts === null ? "" : `${parts[1]}${parts[2]}`;
		const number = form === "numbered" && parts !== null ? Number(parts[2]) : undefined;
		contents.push(code);
		if (sign === "-") {
			read.push({
				kind: "remove",
				head,
				at: number === undefined ? undefined : number + moved,
				old: old.push(code) - 1,
			});
			moved--;
		} else if (sign === "+") {
			read.push({ kind: "add", head, at: number, new: added.push(code) - 1 });
			moved++;
		} else if (sign === " ")
			read.push({
				kind: "same",
				head,
				at: number === undefined ? undefined : number + moved,
				old: old.push(code) - 1,
				new: added.push(code) - 1,
			});
		else read.push({ kind: text.startsWith("@@") ? "hunk" : "same", head, plain: [{ content: code }] });
	}
	const spans = computeIntraLineDiffs(
		read.map((each) => each.kind),
		contents,
	);
	return { lines: read, contents, spans, old: old.join("\n"), new: added.join("\n") };
}

function sideShown(diff: Diff, side: "old" | "new", shown: ShownLines | undefined): ShownLines | undefined {
	if (shown === undefined) return undefined;
	let from: number | undefined;
	let to = 0;
	for (let index = shown.from; index < Math.min(shown.to, diff.lines.length); index++) {
		const at = diff.lines[index]?.[side];
		if (at === undefined) continue;
		from ??= at;
		to = at + 1;
	}
	return from === undefined ? { from: 0, to: 0 } : { from, to };
}

function tokensOf(
	line: DiffLine | undefined,
	old: CodeColors,
	added: CodeColors,
): HighlightedLines[number] | undefined {
	if (line === undefined) return undefined;
	if (line.plain !== undefined) return line.plain;
	if (line.new !== undefined) return added.lines[line.new - added.from];
	return line.old === undefined ? undefined : old.lines[line.old - old.from];
}
