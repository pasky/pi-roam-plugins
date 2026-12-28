import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contract } from "@earendil-works/pi-roam/v1";
import { Locate, NOT_ASKED } from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { belongsTo, type ScreenHold, watchHolds } from "../screen-holds.ts";

const of = (name: string, params: Record<string, unknown>) =>
	belongsTo("here", { Type: { name } as unknown as Contract, params });

test("keeps what belongs to the session or to no place, never what says someone is there", () => {
	assert.equal(of("a.composer", { session: "here", conversation: "1" }), true);
	assert.equal(of("a.models", { provider: "p" }), true);
	assert.equal(of("a.composer", { session: "elsewhere", conversation: "1" }), false);
	assert.equal(of("a.things", { workspace: "elsewhere", kind: "k" }), false);
	assert.equal(of("a.board-cursors", { workspace: "here", board: "b", tab: "t" }), false);
	assert.equal(belongsTo("here", { Type: SessionPresence, params: { session: "here" } }), false);
});

test("looks on at a host's holds without changing them, until it ends", () => {
	class Host {
		readonly #answer = "held";
		hold(_Type: unknown, _params: unknown, _context: unknown, options?: object) {
			return [this.#answer, options];
		}
	}
	const host = new Host();
	const noted: ScreenHold[] = [];
	const end = watchHolds(host, (hold) => noted.push(hold));
	const options = { follow: ["list"] };
	assert.deepEqual(host.hold(Locate, NOT_ASKED, {}, options), ["held", options]);
	assert.deepEqual(noted[0]?.follow, ["list"]);
	end();
	host.hold(Locate, NOT_ASKED, {});
	assert.equal(noted.length, 1);
	assert.equal(Object.hasOwn(host, "hold"), false);
});
