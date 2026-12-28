// The numbering's and the jump list's rules.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { jumpOf, renumbered } from "../numbering.ts";

const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ids.session(id)) as [SessionId, SessionId, SessionId, SessionId];

it("keeps live sessions' numbers and gives a new one the lowest free", () => {
	const first = renumbered([], [a, b, c]);
	assert.deepEqual(
		first.map(({ number }) => number),
		[1, 2, 3],
	);
	assert.deepEqual(renumbered(first, [a, c, d]), [
		{ session: a, number: 1 },
		{ session: c, number: 3 },
		{ session: d, number: 2 },
	]);
});

it("goes to a number at once unless a longer one starts with it, and filters by words otherwise", () => {
	const entries = [15, 1, 2, 33].map((number) => ({
		number,
		name: `Task ${number}`,
		place: number === 2 ? "japan" : "",
	}));
	const says = (query: string) => {
		const { shown, go } = jumpOf(entries, query);
		return { shown: shown.map(({ number }) => number), go: go?.number };
	};
	assert.deepEqual(says(""), { shown: [1, 2, 15, 33], go: undefined });
	assert.deepEqual(says("1"), { shown: [1, 15], go: undefined });
	assert.deepEqual(says("15"), { shown: [15], go: 15 });
	assert.deepEqual(says("2"), { shown: [2], go: 2 });
	assert.deepEqual(says("3"), { shown: [33], go: undefined });
	assert.deepEqual(says("jap task"), { shown: [2], go: undefined });
});
