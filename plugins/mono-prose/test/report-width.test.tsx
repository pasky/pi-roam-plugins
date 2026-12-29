// Real Chromium test of the bubble widths on Elanor's real Message, whose own caps the CSS builds on.

import assert from "node:assert/strict";
import { it } from "node:test";
import { Message } from "@earendil-works/elanor-react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";

const LONG = "word ".repeat(100).trim();

function Said({ report }: { readonly report: boolean }) {
	return (
		<Message.Root align="start" data-transcript-user={report ? "agent" : "person"}>
			<Message.Bubble data-test-bubble="">
				<Message.Text
					data-transcript-agent-output={report ? "" : undefined}
					showLessLabel="Show less"
					showMoreLabel="Show more"
				>
					<p>{LONG}</p>
				</Message.Text>
			</Message.Bubble>
		</Message.Root>
	);
}

it("in a widened column, an agent's report takes 85% of it and a person's message stays compact", async () => {
	const page = await componentPage();
	page.render(
		<div style={{ width: 960 }}>
			<Said report={true} />
			<Said report={false} />
		</div>,
	);
	await waitFor(() => {
		const widths = [...document.querySelectorAll<HTMLElement>("[data-test-bubble]")].map((each) => each.offsetWidth);
		assert.deepEqual(widths, [816, 480]);
	});
});
