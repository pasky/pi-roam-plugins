// Visual sidebar nesting for child side-agent sessions (`pageHold`):
// - Keeps Pi Roam's built-in `RailView`, `PinnedSection`, `PlacesSection`, `ArchiveSection`, and `pasky.subscriptions`
//   100% untouched.
// - Uses CSS flex `order` + Pi Roam's native `--rail-depth` custom property on sibling `<li data-coding-item>` rows
//   inside each `[data-coding-level] > ul` — NEVER reparenting DOM nodes, so React reconciliation stays intact.

import { useEffect, useMemo } from "react";
import type { SideAgentRecord } from "./contract.ts";
import { computeNestedSessionOrder } from "./nesting-order.ts";

/** Extract numeric worktree slot index (e.g. `2` from `.../muaddib-agent-worktree-0002`), or `undefined`. */
function worktreeSlotNumber(worktreePath: string): number | undefined {
	const match = /-agent-worktree-(\d{4,})\/?$/.exec(worktreePath);
	if (match === null) return undefined;
	const n = Number.parseInt(match[1]!, 10);
	return Number.isFinite(n) && n >= 1 ? n : undefined;
}

/** Read inherited `--rail-depth` from an element's parent chain (0 at root). */
function readBaseRailDepth(el: HTMLElement): number {
	const parent = el.parentElement;
	if (parent === null) return 0;
	const raw = getComputedStyle(parent).getPropertyValue("--rail-depth").trim();
	const parsed = Number.parseFloat(raw);
	return Number.isFinite(parsed) ? parsed : 0;
}

/** Apply visual nesting to every rendered `[data-coding-level]` list in the sidebar. */
function applySidebarNesting(
	bySession: ReadonlyMap<string, SideAgentRecord>,
	parentBySession: ReadonlyMap<string, string | null>,
): void {
	const levels = document.querySelectorAll<HTMLElement>("[data-coding-places] [data-coding-level]");
	for (const levelEl of levels) {
		const ul = levelEl.querySelector<HTMLElement>(":scope > ul, :scope > div > ul");
		if (ul === null) continue;

		const items = Array.from(ul.children).filter((child): child is HTMLElement => child.tagName === "LI");
		if (items.length === 0) continue;

		const beforeSessions: HTMLElement[] = [];
		const sessionItems: { readonly id: string; readonly el: HTMLElement }[] = [];
		const afterSessions: HTMLElement[] = [];

		let seenSession = false;
		for (const li of items) {
			const ofKind = li.getAttribute("data-coding-item-of");
			const id = li.getAttribute("data-coding-item");
			if (ofKind === "session" && id !== null) {
				seenSession = true;
				sessionItems.push({ id, el: li });
				const rec = bySession.get(id);
				if (rec !== undefined) {
					if (li.getAttribute("data-pasky-side-agent") !== rec.branch) {
						li.setAttribute("data-pasky-side-agent", rec.branch);
					}
					const slotNum = worktreeSlotNumber(rec.worktreePath);
					const slotStr = slotNum === undefined ? null : String(slotNum);
					if (slotStr !== null && li.getAttribute("data-pasky-side-agent-slot") !== slotStr) {
						li.setAttribute("data-pasky-side-agent-slot", slotStr);
					} else if (slotStr === null && li.hasAttribute("data-pasky-side-agent-slot")) {
						li.removeAttribute("data-pasky-side-agent-slot");
					}
				} else {
					if (li.hasAttribute("data-pasky-side-agent")) li.removeAttribute("data-pasky-side-agent");
					if (li.hasAttribute("data-pasky-side-agent-slot")) li.removeAttribute("data-pasky-side-agent-slot");
				}
			} else if (!seenSession) {
				beforeSessions.push(li);
			} else {
				afterSessions.push(li);
			}
		}

		if (sessionItems.length === 0) continue;

		const ordered = computeNestedSessionOrder(
			sessionItems.map((s) => s.id),
			parentBySession,
		);
		const hasNesting = ordered.some((entry) => entry.nestLevel > 0);

		if (!hasNesting) {
			if (ul.hasAttribute("data-pasky-side-agent-tree")) {
				ul.removeAttribute("data-pasky-side-agent-tree");
			}
			for (const li of items) {
				if (li.style.order !== "") li.style.order = "";
				if (li.hasAttribute("data-pasky-side-agent-nested")) {
					li.removeAttribute("data-pasky-side-agent-nested");
					li.style.removeProperty("--rail-depth");
				}
				if (li.hasAttribute("data-pasky-side-agent-more")) {
					li.removeAttribute("data-pasky-side-agent-more");
				}
			}
			continue;
		}

		if (ul.getAttribute("data-pasky-side-agent-tree") !== "true") {
			ul.setAttribute("data-pasky-side-agent-tree", "true");
		}
		const baseDepth = readBaseRailDepth(ul);
		const byId = new Map(sessionItems.map((s) => [s.id, s.el]));

		let order = 0;
		for (const li of beforeSessions) {
			const val = String(order++);
			if (li.style.order !== val) li.style.order = val;
		}
		for (let i = 0; i < ordered.length; i++) {
			const { id, nestLevel } = ordered[i]!;
			const li = byId.get(id);
			if (li === undefined) continue;
			const val = String(order++);
			if (li.style.order !== val) li.style.order = val;
			if (nestLevel > 0) {
				const nestStr = String(nestLevel);
				if (li.getAttribute("data-pasky-side-agent-nested") !== nestStr) {
					li.setAttribute("data-pasky-side-agent-nested", nestStr);
				}
				const depthStr = String(baseDepth + nestLevel);
				if (li.style.getPropertyValue("--rail-depth") !== depthStr) {
					li.style.setProperty("--rail-depth", depthStr);
				}
				// Check whether another sibling follows at the same `nestLevel` before returning to a shallower depth.
				let hasMore = false;
				for (let j = i + 1; j < ordered.length; j++) {
					const nextLevel = ordered[j]!.nestLevel;
					if (nextLevel < nestLevel) break;
					if (nextLevel === nestLevel) {
						hasMore = true;
						break;
					}
				}
				if (hasMore) {
					if (li.getAttribute("data-pasky-side-agent-more") !== "true") {
						li.setAttribute("data-pasky-side-agent-more", "true");
					}
				} else if (li.hasAttribute("data-pasky-side-agent-more")) {
					li.removeAttribute("data-pasky-side-agent-more");
				}
			} else {
				if (li.hasAttribute("data-pasky-side-agent-nested")) {
					li.removeAttribute("data-pasky-side-agent-nested");
					li.style.removeProperty("--rail-depth");
				}
				if (li.hasAttribute("data-pasky-side-agent-more")) {
					li.removeAttribute("data-pasky-side-agent-more");
				}
			}
		}
		for (const li of afterSessions) {
			const val = String(order++);
			if (li.style.order !== val) li.style.order = val;
		}
	}
}

/** Headless controller keeping sidebar side-agent nesting synchronized with live `records`. */
export function RailNestingController({ records }: { readonly records: readonly SideAgentRecord[] }) {
	const { bySession, parentBySession } = useMemo(() => {
		const by = new Map<string, SideAgentRecord>();
		const parents = new Map<string, string | null>();
		for (const rec of records) {
			if (!rec.archived) {
				by.set(rec.session, rec);
				parents.set(rec.session, rec.parentSession);
			}
		}
		return { bySession: by, parentBySession: parents };
	}, [records]);

	useEffect(() => {
		let raf = 0;
		let applying = false;
		const run = () => {
			raf = 0;
			if (applying) return;
			applying = true;
			try {
				applySidebarNesting(bySession, parentBySession);
			} finally {
				applying = false;
			}
		};
		const schedule = () => {
			if (applying || raf !== 0) return;
			raf = requestAnimationFrame(run);
		};

		run();

		const observer = new MutationObserver(() => schedule());
		const root = document.body;
		observer.observe(root, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			if (raf !== 0) cancelAnimationFrame(raf);
		};
	}, [bySession, parentBySession]);

	return null;
}
