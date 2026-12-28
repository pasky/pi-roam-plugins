// The numbering's and the typed digits' rules.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { renumbered, typedNumber } from "../numbering.ts";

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

it("goes to a typed number at once unless a longer one starts with it, and starts over from a digit that fits none", () => {
	const numbers = [15, 1, 2, 33];
	assert.deepEqual(typedNumber(numbers, "", "2"), { digits: "2", go: 2 });
	assert.deepEqual(typedNumber(numbers, "", "1"), { digits: "1", go: undefined });
	assert.deepEqual(typedNumber(numbers, "1", "5"), { digits: "15", go: 15 });
	assert.deepEqual(typedNumber(numbers, "", "3"), { digits: "3", go: undefined });
	assert.deepEqual(typedNumber(numbers, "3", "2"), { digits: "2", go: 2 });
	assert.deepEqual(typedNumber(numbers, "1", "9"), { digits: "", go: undefined });
});
