// A Wrap toggle beside Copy on the code blocks of answers whose lines don't fit the text column. Pi Roam draws the
// blocks, so the toggle is a portal into the block's own actions, and an attribute on the block wraps it.

import { IconButton } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useState } from "react";
import { messages } from "./messages.ts";

/** Code blocks in assistant answers, at any depth (lists, quotes, `<details>`). */
const BLOCK_SELECTOR = "[data-transcript-answer] [data-transcript-markdown] [data-code-snippet]";

/** What the person picked for a block, kept while the block stays in the page. */
const picked = new WeakMap<HTMLElement, boolean>();

type LongBlock = { readonly block: HTMLElement; readonly slot: HTMLElement };

type Measure = { readonly text: string; readonly font: string; readonly width: number };
const measured = new WeakMap<HTMLElement, Measure>();

/** How wide `code`'s longest line is unwrapped, measured out of sight: whether the block itself is wrapped is no matter. */
function lineWidth(code: HTMLElement): number {
	const { font, letterSpacing, tabSize } = getComputedStyle(code);
	const text = code.textContent ?? "";
	const last = measured.get(code);
	if (last?.text === text && last.font === font) return last.width;
	const probe = document.createElement("div");
	probe.style.cssText = "position: absolute; inline-size: max-content; white-space: pre;";
	// In a shadow root, so the page's styles leave it alone.
	const host = document.createElement("div");
	host.setAttribute("aria-hidden", "true");
	host.style.cssText =
		"position: fixed; inset: 0 auto auto 0; inline-size: 0; block-size: 0; overflow: hidden; visibility: hidden;";
	host.attachShadow({ mode: "open" }).append(probe);
	Object.assign(probe.style, { font, letterSpacing, tabSize });
	probe.textContent = text;
	document.body.append(host);
	const { width } = probe.getBoundingClientRect();
	host.remove();
	// Not kept while a font still loads: the text is in its fallback till then.
	if (document.fonts.status === "loaded") measured.set(code, { text, font, width });
	return width;
}

const px = (value: string) => Number.parseFloat(value) || 0;

/**
 * Whether a block's longest line, unwrapped, doesn't fit the text column. The room the toggle itself takes doesn't
 * count, nor whether the block is wrapped: the answer depends on the text and the column alone.
 */
function isLong(block: HTMLElement): boolean {
	const pre = block.querySelector("pre");
	const code = pre?.querySelector("code");
	const scroller = pre?.parentElement;
	const column = block.parentElement;
	if (!pre || !code || !scroller || column === null) return false;
	const inColumn = getComputedStyle(column);
	const room = column.clientWidth - px(inColumn.paddingInlineStart) - px(inColumn.paddingInlineEnd);
	// Hidden, such as in closed `<details>`: looked at again once its size changes.
	if (room <= 0 || block.offsetWidth === 0) return false;
	const inPre = getComputedStyle(pre);
	const toggle = block.querySelector<HTMLElement>("[data-pasky-code-wrap-toggle]")?.offsetWidth ?? 0;
	const around =
		px(inPre.paddingInlineStart) + px(inPre.paddingInlineEnd) + block.offsetWidth - scroller.offsetWidth - toggle;
	return lineWidth(code) + around > room + 1;
}

/** Reports the answers' code blocks with long lines, and where their toggle goes, as they come, change and go. */
function watchLongBlocks(report: (blocks: readonly LongBlock[]) => void): () => void {
	const long = new Map<HTMLElement, HTMLElement>();
	const pending = new Set<HTMLElement>();
	let frame: number | null = null;

	const flush = () => {
		frame = null;
		let changed = false;
		for (const block of long.keys()) {
			if (!block.isConnected) {
				long.delete(block);
				changed = true;
			}
		}
		for (const block of pending) {
			if (!block.isConnected) continue;
			resizes.observe(block);
			// Its column too: a block grown to its text keeps its size as the column changes.
			if (block.parentElement !== null) resizes.observe(block.parentElement);
			const slot = block.querySelector<HTMLElement>("[data-copy-state]")?.parentElement;
			const next = slot && isLong(block) ? slot : undefined;
			if (next === long.get(block)) continue;
			if (next === undefined) long.delete(block);
			else long.set(block, next);
			changed = true;
		}
		pending.clear();
		if (changed) report([...long].map(([block, slot]) => ({ block, slot })));
	};
	const schedule = () => {
		frame ??= requestAnimationFrame(flush);
	};
	const queue = (node: Node) => {
		const element = node instanceof Element ? node : node.parentElement;
		if (element === null) return;
		const around = element.closest<HTMLElement>(BLOCK_SELECTOR);
		if (around !== null) pending.add(around);
		else for (const block of element.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) pending.add(block);
	};

	const resizes = new ResizeObserver((entries) => {
		for (const { target } of entries) {
			if (target.isConnected) queue(target);
			else resizes.unobserve(target);
		}
		schedule();
	});
	const mutations = new MutationObserver((records) => {
		let removed = false;
		for (const record of records) {
			if (record.type === "characterData") queue(record.target);
			else if (record.target instanceof Element && record.target.closest(BLOCK_SELECTOR) !== null)
				queue(record.target);
			else for (const node of record.addedNodes) queue(node);
			removed ||= record.removedNodes.length > 0;
		}
		if (pending.size > 0 || (removed && long.size > 0)) schedule();
	});
	mutations.observe(document.body, { childList: true, subtree: true, characterData: true });
	queue(document.body);
	schedule();

	return () => {
		if (frame !== null) cancelAnimationFrame(frame);
		mutations.disconnect();
		resizes.disconnect();
	};
}

/** The Wrap toggles of every long code block in the page's answers. */
export function CodeWrapToggles({ wrapByDefault }: { readonly wrapByDefault: boolean }) {
	const [blocks, setBlocks] = useState<readonly LongBlock[]>([]);
	useEffect(() => watchLongBlocks(setBlocks), []);
	return blocks.map(({ block, slot }) =>
		createPortal(<CodeWrapToggle block={block} byDefault={wrapByDefault} />, slot, keyOf(block)),
	);
}

const keys = new WeakMap<HTMLElement, string>();
let lastKey = 0;

function keyOf(block: HTMLElement): string {
	let key = keys.get(block);
	if (key === undefined) {
		lastKey += 1;
		key = String(lastKey);
		keys.set(block, key);
	}
	return key;
}

function CodeWrapToggle({ block, byDefault }: { readonly block: HTMLElement; readonly byDefault: boolean }) {
	const { t } = useMessages(messages);
	const [pick, setPick] = useState(() => picked.get(block));
	const wrapped = pick ?? byDefault;

	useLayoutEffect(() => {
		block.dataset.paskyCodeWrap = wrapped ? "on" : "off";
		return () => {
			delete block.dataset.paskyCodeWrap;
		};
	}, [block, wrapped]);

	return (
		<IconButton
			aria-label={t("wrapLines")}
			aria-pressed={wrapped}
			data-pasky-code-wrap-toggle=""
			onClick={() => {
				picked.set(block, !wrapped);
				setPick(!wrapped);
			}}
			semantic={wrapped ? "information" : "neutral"}
			title={t("wrapLines")}
		>
			{/* Material Symbols' "wrap text", which Pi Roam doesn't hand to plugins. */}
			<svg aria-hidden="true" fill="currentColor" viewBox="0 -960 960 960">
				<path d="M570-192 432-330l138-138 51 51-52 51h103q29.83 0 50.91-21.12 21.09-21.12 21.09-51T722.91-489q-21.08-21-50.91-21H192v-72h480q60.48 0 102.24 41.76T816-438q0 60.48-41.76 102.24T672-294H570l51 51-51 51ZM192-294v-72h192v72H192Zm0-432v-72h576v72H192Z" />
			</svg>
		</IconButton>
	);
}
