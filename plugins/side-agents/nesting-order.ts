// Pure parent-child session ordering helper for visual sidebar nesting and management sheet display.

export type OrderedSessionItem = {
	readonly id: string;
	readonly nestLevel: number;
};

/**
 * Reorder a flat list of visible session IDs so child side-agent sessions immediately follow their parent
 * (recursively up to any depth) while preserving the relative order of siblings and top-level sessions.
 */
export function computeNestedSessionOrder(
	domSessionIds: readonly string[],
	parentBySession: ReadonlyMap<string, string | null>,
): readonly OrderedSessionItem[] {
	const present = new Set(domSessionIds);
	const childrenByParent = new Map<string, string[]>();
	const roots: string[] = [];

	for (const id of domSessionIds) {
		const parent = parentBySession.get(id) ?? null;
		if (parent !== null && parent !== id && present.has(parent)) {
			let list = childrenByParent.get(parent);
			if (list === undefined) {
				list = [];
				childrenByParent.set(parent, list);
			}
			list.push(id);
		} else {
			roots.push(id);
		}
	}

	const ordered: OrderedSessionItem[] = [];
	const visited = new Set<string>();

	const visit = (id: string, nestLevel: number) => {
		if (visited.has(id)) return;
		visited.add(id);
		ordered.push({ id, nestLevel });
		const kids = childrenByParent.get(id);
		if (kids === undefined) return;
		for (const kid of kids) visit(kid, nestLevel + 1);
	};

	for (const root of roots) visit(root, 0);
	// Guard against any theoretical cycle in parent pointers.
	for (const id of domSessionIds) {
		if (!visited.has(id)) visit(id, 0);
	}
	return ordered;
}

/** The ids nested anywhere below the item at `index` of `ordered`. */
export function descendantsAt(ordered: readonly OrderedSessionItem[], index: number): readonly string[] {
	const level = ordered[index]!.nestLevel;
	const out: string[] = [];
	for (const item of ordered.slice(index + 1)) {
		if (item.nestLevel <= level) break;
		out.push(item.id);
	}
	return out;
}
