// Shared DOM rendezvous for compact status items placed in the dock row above the composer
// (to the right of session summary, to the left of Elevated / Share; or in a synthetic dock line for subagent panes).

import { type RefObject, useLayoutEffect, useState } from "react";

const DOCK_LINE_ATTR = "data-pasky-dock-line";
const DOCK_META_ATTR = "data-pasky-dock-meta";
const DOCK_ITEM_ATTR = "data-pasky-dock-item";
const RIGHT_CONTROLS = ":scope > [data-coding-elevated], :scope > [data-coding-here]";

/** Find the direct child of `dock` that represents the built-in `.dockLine`, if any. */
function findBuiltInDockLine(dock: HTMLElement, composer: HTMLElement | null): HTMLElement | null {
	for (const child of dock.children) {
		if (!(child instanceof HTMLElement)) continue;
		if (child === composer || child.hasAttribute("data-composer")) break;
		if (!child.hasAttribute(DOCK_LINE_ATTR)) return child;
	}
	return null;
}

/** Place `node` directly before `before` inside `parent`, preserving focus when possible. */
function placeBefore(parent: HTMLElement, node: HTMLElement, before: Element | null): void {
	if (before !== null) {
		if (node.parentElement === parent && node.nextElementSibling === before) return;
		if (node.parentElement === parent && typeof parent.moveBefore === "function") {
			parent.moveBefore(node, before);
			return;
		}
		parent.insertBefore(node, before);
		return;
	}
	if (node.parentElement === parent && node.nextElementSibling === null) return;
	parent.append(node);
}

/** Keep `[data-pasky-dock-meta]` immediately before Elevated / Share inside `dockLine`. */
function positionMeta(dockLine: HTMLElement, meta: HTMLElement): void {
	const before = dockLine.querySelector(RIGHT_CONTROLS);
	if (before !== null) {
		placeBefore(dockLine, meta, before);
	} else if (meta.parentElement !== dockLine) {
		dockLine.append(meta);
	}
}

/** Remove empty synthetic containers left behind after an item detaches or migrates. */
function pruneEmpty(meta: HTMLElement | null, syntheticLine: HTMLElement | null): void {
	if (meta !== null && meta.childElementCount === 0) meta.remove();
	if (syntheticLine?.hasAttribute(DOCK_LINE_ATTR) && syntheticLine.childElementCount === 0) {
		syntheticLine.remove();
	}
}

/**
 * Mount a named, ordered portal target inside `[data-pasky-dock-meta]` above the enclosing composer.
 * Returns `null` when the composer is not inside a `[data-main-foot]` dock (e.g. start screen).
 */
export function useDockMetaSlot(
	anchorRef: RefObject<HTMLSpanElement | null>,
	name: string,
	order: number,
): HTMLSpanElement | null {
	const [slot, setSlot] = useState<HTMLSpanElement | null>(null);

	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		const dock = anchor?.closest<HTMLElement>("[data-main-foot]") ?? null;
		if (dock === null) return;

		const doc = dock.ownerDocument;
		const composer = anchor?.closest<HTMLElement>("[data-composer]") ?? null;
		const item = doc.createElement("span");
		item.setAttribute(DOCK_ITEM_ATTR, name);
		item.style.order = String(order);

		let observedLine: HTMLElement | null = null;
		let lineObserver: MutationObserver | undefined;
		let currentMeta: HTMLElement | null = null;

		const attach = (): void => {
			const builtIn = findBuiltInDockLine(dock, composer);
			const existingSynthetic = dock.querySelector<HTMLElement>(`:scope > [${DOCK_LINE_ATTR}]`);
			let targetLine: HTMLElement;

			if (builtIn !== null) {
				targetLine = builtIn;
			} else if (existingSynthetic !== null) {
				targetLine = existingSynthetic;
			} else {
				const created = doc.createElement("div");
				created.setAttribute(DOCK_LINE_ATTR, "");
				placeBefore(dock, created, composer?.parentElement === dock ? composer : dock.firstElementChild);
				targetLine = created;
			}

			let meta = targetLine.querySelector<HTMLElement>(`:scope > [${DOCK_META_ATTR}]`);
			if (meta === null) {
				meta = doc.createElement("div");
				meta.setAttribute(DOCK_META_ATTR, "");
			}
			positionMeta(targetLine, meta);

			if (item.parentElement !== meta) {
				const prevMeta = currentMeta;
				const siblings = [...meta.querySelectorAll<HTMLElement>(`:scope > [${DOCK_ITEM_ATTR}]`)];
				const nextSibling = siblings.find((other) => Number(other.style.order) > order) ?? null;
				placeBefore(meta, item, nextSibling);
				if (prevMeta !== null && prevMeta !== meta) {
					pruneEmpty(prevMeta, prevMeta.parentElement);
				}
			}

			if (builtIn !== null && existingSynthetic !== null && existingSynthetic !== builtIn) {
				pruneEmpty(existingSynthetic.querySelector<HTMLElement>(`:scope > [${DOCK_META_ATTR}]`), existingSynthetic);
			}

			currentMeta = meta;

			if (observedLine !== targetLine) {
				lineObserver?.disconnect();
				observedLine = targetLine;
				lineObserver = new MutationObserver(() => {
					if (!item.isConnected || !meta.isConnected) {
						attach();
						return;
					}
					positionMeta(targetLine, meta);
				});
				lineObserver.observe(targetLine, { childList: true });
			}
		};

		attach();
		setSlot(item);

		const dockObserver = new MutationObserver(() => attach());
		dockObserver.observe(dock, { childList: true });

		return () => {
			dockObserver.disconnect();
			lineObserver?.disconnect();
			const parentMeta = item.parentElement;
			const parentLine = parentMeta?.parentElement ?? null;
			item.remove();
			pruneEmpty(
				parentMeta?.hasAttribute(DOCK_META_ATTR) ? parentMeta : null,
				parentLine?.hasAttribute(DOCK_LINE_ATTR) ? parentLine : null,
			);
			setSlot(null);
		};
	}, [anchorRef, name, order]);

	return slot;
}
