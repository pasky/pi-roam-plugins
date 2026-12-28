// Which sessions stay connected: the ones visited last, newest first.

/** Each one keeps its worker process running (about 60 to 105 MB). */
export const KEEP = 10;

/** `recent` after a visit to `visited`: the same array when it is the newest already. */
export function visit<T>(recent: readonly T[], visited: T): readonly T[] {
	if (recent[0] === visited) return recent;
	return [visited, ...recent.filter((each) => each !== visited)].slice(0, KEEP);
}
