// Real Chromium test: the edge ticks must not make the chat tab scroll sideways.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { createElement as h } from "react";
import { observeTranscriptEdgeTicks } from "../edge-tick.ts";
import "../quiet-work.css";

it("edge ticks' hit areas stay inside the chat tab, which scrolls whatever sticks out of it", async () => {
	const page = await componentPage();
	// As Pi Roam nests them: the tab's own scroller, the list, the transcript's scroller (its scrollbar an overlay).
	page.render(
		h(
			"div",
			{ "data-test-tab": "", style: { overflow: "auto", width: 600, height: 300 } },
			h(
				"div",
				{ style: { position: "relative", height: 300 } },
				h(
					"div",
					{ "data-transcript-scroller": "", style: { height: 300, overflowY: "auto", scrollbarWidth: "none" } },
					h(
						"div",
						{ "data-selectable": "" },
						h("div", { "data-transcript-user": "", style: { height: 400 } }),
						h("div", { "data-transcript-answer": "note", style: { height: 400 } }),
						h("div", { "data-transcript-answer": "final", style: { height: 400 } }),
					),
				),
			),
		),
	);
	const tab = await waitFor(() => {
		const element = document.querySelector<HTMLElement>("[data-test-tab]");
		assert.ok(element !== null);
		return element;
	});
	const stop = observeTranscriptEdgeTicks({ final: "final", note: "note", user: "user" });
	try {
		await waitFor(() => assert.equal(tab.querySelectorAll("[data-pasky-edge-tick]").length, 3));
		assert.equal(tab.scrollWidth - tab.clientWidth, 0, "the tab overflows sideways");
	} finally {
		stop();
	}
});
