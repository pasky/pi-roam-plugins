import assert from "node:assert/strict";
import { test } from "node:test";
import { KEEP, visit } from "../recent.ts";

test("a visit goes first, once, and lets go of the oldest past the limit", () => {
	const full = Array.from({ length: KEEP }, (_, i) => i);
	assert.deepEqual(visit(full, 3).slice(0, 5), [3, 0, 1, 2, 4]);
	assert.equal(visit(full, 3).length, KEEP);
	assert.deepEqual(visit(full, 99), [99, ...full.slice(0, -1)]);
	assert.equal(visit(full, 0), full);
});
