// The form keeps what it doesn't show.

import assert from "node:assert/strict";
import { it } from "node:test";
import "@earendil-works/pi-roam/v1/testing/component";
import { parseConfig, toEditable } from "../policy-form.tsx";

it("keeps the on/off settings, which it does not show", () => {
	const rules = [
		{ match: "a/b", enabled: false },
		{ match: "c/d", reserveTokens: 5, enabled: true },
	];
	const parsed = parseConfig(toEditable(rules), "7", "", "", false);
	assert.deepEqual(parsed, { ok: true, config: { enabled: false, reserveTokens: 7, rules } });
});
