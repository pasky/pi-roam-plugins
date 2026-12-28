// Visual sidebar nesting for child side-agent sessions (`pageHold`):
// - Keeps Pi Roam's built-in `RailView`, `PinnedSection`, `PlacesSection`, `ArchiveSection`, and `pasky.subscriptions`
//   100% untouched.
// - Uses CSS flex `order` + Pi Roam's native `--rail-depth` custom property on sibling `<li data-coding-item>` rows
//   inside each `[data-coding-level] > ul` — NEVER reparenting DOM nodes, so React reconciliation stays intact.
// - Hides the subtrees the person folded, and adds one element of its own to each side agent's line (before the row's
//   link) for its badge (`rail-badge.tsx`): worktree number, agent id, fold.

import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DirtyPool, SideAgentRecord } from "./contract.ts";
import { messages } from "./messages.ts";
import { computeNestedSessionOrder, descendantsAt } from "./nesting-order.ts";
import { RailBadge } from "./rail-badge.tsx";
import { useFolded, useSessionRows } from "./rail-state.ts";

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

const HOST = "data-pasky-side-agent-host";
const FOLDED_AWAY = "data-pasky-side-agent-folded-away";

/** A session row to badge: the element the badge is drawn into, and the side agents nested below the row. */
type BadgePlace = { readonly host: HTMLElement; readonly session: string; readonly descendants: readonly string[] };

/** The badge element of the row in `item`, made right before the row's link; `undefined` for a row with no link. */
function hostIn(item: HTMLElement): HTMLElement | undefined {
	const link = item.querySelector<HTMLElement>(":scope > * > [data-coding-row]");
	if (link === null) return undefined;
	const made = link.parentElement!.querySelector<HTMLElement>(`:scope > [${HOST}]`);
	if (made !== null) return made;
	const host = document.createElement("span");
	host.setAttribute(HOST, "");
	link.before(host);
	return host;
}

/** Whether two passes found the same rows to badge. */
function samePlaces(a: readonly BadgePlace[], b: readonly BadgePlace[]): boolean {
	return (
		a.length === b.length &&
		a.every((place, i) => {
			const other = b[i]!;
			return (
				place.host === other.host &&
				place.session === other.session &&
				place.descendants.join() === other.descendants.join()
			);
		})
	);
}

/** Apply visual nesting to every rendered `[data-coding-level]` list in the sidebar. */
function applySidebarNesting(
	bySession: ReadonlyMap<string, SideAgentRecord>,
	parentBySession: ReadonlyMap<string, string | null>,
	folded: ReadonlySet<string>,
	dirty: readonly DirtyPool[],
): readonly BadgePlace[] {
	const places: BadgePlace[] = [];
	const badge = (item: HTMLElement, session: string, descendants: readonly string[]) => {
		if (!bySession.has(session) && descendants.length === 0) return;
		const host = hostIn(item);
		if (host !== undefined) places.push({ host, session, descendants });
	};
	// A pinned session stands alone: its children stay in the tree.
	for (const item of document.querySelectorAll<HTMLElement>("[data-coding-pinned-item]"))
		badge(item, item.getAttribute("data-coding-pinned-item")!, []);
	for (const { workspace } of dirty)
		for (const item of document.querySelectorAll<HTMLElement>(`[data-coding-item="${workspace}"]`)) {
			const host = hostIn(item);
			if (host !== undefined) places.push({ host, session: workspace, descendants: [] });
		}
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
		const itemOf = new Map(sessionItems.map((s) => [s.id, s.el]));
		const away = new Set<string>();
		for (const [index, { id }] of ordered.entries()) {
			const descendants = descendantsAt(ordered, index);
			if (folded.has(id)) for (const each of descendants) away.add(each);
			badge(itemOf.get(id)!, id, descendants);
		}
		for (const { id, el } of sessionItems)
			if (el.hasAttribute(FOLDED_AWAY) !== away.has(id)) el.toggleAttribute(FOLDED_AWAY);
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
		let order = 0;
		for (const li of beforeSessions) {
			const val = String(order++);
			if (li.style.order !== val) li.style.order = val;
		}
		for (let i = 0; i < ordered.length; i++) {
			const { id, nestLevel } = ordered[i]!;
			const li = itemOf.get(id);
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
	const live = new Set(places.map(({ host }) => host));
	for (const host of document.querySelectorAll<HTMLElement>(`[${HOST}]`)) if (!live.has(host)) host.remove();
	return places;
}

/** Keeps the sidebar's side-agent nesting, folds and badges in step with `records` and the rail as it is drawn. */
export function RailNestingController({
	records,
	dirty,
	onDirty,
}: {
	readonly records: readonly SideAgentRecord[];
	readonly dirty: readonly DirtyPool[];
	/** The warning beside a project with dirty worktrees was pressed. */
	readonly onDirty: () => void;
}) {
	const { t } = useMessages(messages);
	const { bySession, parentBySession } = useMemo(() => {
		const by = new Map<string, SideAgentRecord>();
		const parents = new Map<string, string | null>();
		for (const rec of records) {
			by.set(rec.session, rec);
			parents.set(rec.session, rec.parentSession);
		}
		return { bySession: by, parentBySession: parents };
	}, [records]);
	const sessions = useSessionRows();
	const { folded, ready, setFolded } = useFolded();
	const [places, setPlaces] = useState<readonly BadgePlace[]>([]);

	// Arriving at a session shows its row: its parents unfold, once per arrival, so folding them again afterwards holds.
	const route = useRoute();
	const at = route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
	const arrived = useRef<string>(undefined);
	useEffect(() => {
		if (!ready || records.length === 0 || arrived.current === at) return;
		arrived.current = at;
		const seen = new Set<string>();
		for (let up = at && parentBySession.get(at); up && !seen.has(up); up = parentBySession.get(up)) seen.add(up);
		setFolded((now) => (now.some((id) => seen.has(id)) ? now.filter((id) => !seen.has(id)) : now));
	}, [at, ready, records, parentBySession, setFolded]);

	useEffect(() => {
		let raf = 0;
		const run = () => {
			raf = 0;
			const found = applySidebarNesting(bySession, parentBySession, folded, dirty);
			setPlaces((now) => (samePlaces(now, found) ? now : found));
		};
		run();
		const observer = new MutationObserver(() => {
			if (raf === 0) raf = requestAnimationFrame(run);
		});
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			if (raf !== 0) cancelAnimationFrame(raf);
		};
	}, [bySession, parentBySession, folded, dirty]);
	useEffect(
		() => () => {
			for (const host of document.querySelectorAll(`[${HOST}]`)) host.remove();
			for (const item of document.querySelectorAll(`[${FOLDED_AWAY}]`)) item.removeAttribute(FOLDED_AWAY);
		},
		[],
	);

	const toggle = useCallback(
		(session: string) =>
			setFolded((now) => (now.includes(session) ? now.filter((id) => id !== session) : [...now, session])),
		[setFolded],
	);
	return places.map(({ host, session, descendants }) => {
		const pool = dirty.find(({ workspace }) => workspace === session);
		if (pool !== undefined) {
			const label = t("dirtyWorktrees", pool.worktrees.map((path) => `⎇${worktreeSlotNumber(path)}`).join(", "));
			return createPortal(
				<button aria-label={label} className="pasky-side-agent-dirty" onClick={onDirty} title={label} type="button">
					⚠
				</button>,
				host,
				session,
			);
		}
		const record = bySession.get(session);
		return createPortal(
			<RailBadge
				agentId={record?.agentId}
				folded={folded.has(session)}
				hidden={descendants.flatMap((id) => sessions.get(id) ?? [])}
				name={sessions.get(session)?.name ?? ""}
				onToggle={descendants.length === 0 ? undefined : () => toggle(session)}
				slot={record === undefined ? undefined : worktreeSlotNumber(record.worktreePath)}
			/>,
			host,
			session,
		);
	});
}
