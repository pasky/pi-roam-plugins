// Unit tests for pasky.sticky-defaults pure decision logic.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId, PluginName, SessionId } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, type InputAuthor, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { firstPersonAuthor, sameModelChoice } from "../logic.ts";

const PASKY = "01a2b31c-d2c2-71fe-8c62-3db58557fbea" as PersonId;
const OTHER_SESSION = "01a2b31c-d2c2-71fe-8c62-3db58557fbeb" as SessionId;

function inputEntry(author: InputAuthor) {
	return { kind: INPUT_ENTRY, data: { author } };
}

describe("sameModelChoice", () => {
	const a: ModelChoice = {
		provider: "prov-1" as ProviderId,
		model: "claude-opus-5-6" as ModelId,
		thinking: "low",
	};
	const b: ModelChoice = {
		provider: "prov-1" as ProviderId,
		model: "claude-opus-5-6" as ModelId,
		thinking: "high",
	};
	const c: ModelChoice = {
		provider: "prov-2" as ProviderId,
		model: "claude-opus-5-6" as ModelId,
		thinking: "low",
	};

	it("compares provider, model, and thinking level", () => {
		assert.equal(sameModelChoice(a, { ...a }), true);
		assert.equal(sameModelChoice(a, b), false);
		assert.equal(sameModelChoice(a, c), false);
		assert.equal(sameModelChoice(null, null), true);
		assert.equal(sameModelChoice(a, null), false);
	});
});

describe("firstPersonAuthor", () => {
	it("returns the person id on the first turn of a person-started session", () => {
		const entries = [inputEntry({ kind: "person", person: PASKY, name: "Pasky" })];
		assert.equal(firstPersonAuthor(entries, false), PASKY);
	});

	it("ignores sessions that already have an assistant entry", () => {
		const entries = [
			{ kind: "pi.assistant", data: {} },
			inputEntry({ kind: "person", person: PASKY, name: "Pasky" }),
		];
		assert.equal(firstPersonAuthor(entries, false), undefined);
	});

	it("ignores truncated histories", () => {
		const entries = [inputEntry({ kind: "person", person: PASKY, name: "Pasky" })];
		assert.equal(firstPersonAuthor(entries, true), undefined);
	});

	it("ignores agent-spawned sessions", () => {
		const entries = [inputEntry({ kind: "agent", session: OTHER_SESSION, name: "Parent" })];
		assert.equal(firstPersonAuthor(entries, false), undefined);
	});

	it("ignores plugin-started sessions", () => {
		const entries = [inputEntry({ kind: "plugin", plugin: "acme.webhook" as PluginName, name: "Webhook" })];
		assert.equal(firstPersonAuthor(entries, false), undefined);
	});

	it("handles drawn input entries", () => {
		const entries = [
			{
				kind: "custom.drawn",
				data: { harness: "drawn", author: { kind: "person", person: PASKY, name: "Pasky" }, drawn: {} },
			},
		];
		assert.equal(firstPersonAuthor(entries, false), PASKY);
	});

	it("uses the earliest input entry when multiple exist before the first assistant reply", () => {
		const entries = [
			inputEntry({ kind: "person", person: PASKY, name: "Pasky" }),
			inputEntry({ kind: "agent", session: OTHER_SESSION, name: "Parent" }),
		];
		// Descending order: index 1 is earliest (agent) -> not person-started.
		assert.equal(firstPersonAuthor(entries, false), undefined);
	});
});
