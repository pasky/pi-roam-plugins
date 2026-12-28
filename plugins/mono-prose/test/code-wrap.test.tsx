// Real Chromium test of the Wrap toggle on Elanor's real code blocks. The page loads this plugin, its page hold too.

import assert from "node:assert/strict";
import { it } from "node:test";
import { CodeBlock } from "@earendil-works/elanor-markdown/react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { MonoCodeWrap } from "../contract.ts";

function WrapByDefault() {
	const [, set] = usePreference(MonoCodeWrap);
	const action = useAction();
	return (
		<button data-test-wrap-default="" onClick={() => action.run((ctx) => set("on", ctx))} type="button">
			on
		</button>
	);
}

function Answer({ code }: { readonly code: readonly string[] }) {
	return (
		<div style={{ containerType: "inline-size", width: 1000 }}>
			<div data-transcript-answer="final" style={{ width: 500, marginInline: "auto" }}>
				<div data-transcript-markdown="">
					<div>
						{code.map((text, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list.
							<CodeBlock code={text} key={index} language={null} open={false} />
						))}
					</div>
				</div>
			</div>
			<WrapByDefault />
		</div>
	);
}

const SHORT = "ls -la";
const LONG = "word ".repeat(100).trim();
const blocks = () => [...document.querySelectorAll<HTMLElement>("[data-code-snippet]")];
const toggleOf = (block: HTMLElement | undefined) =>
	block?.querySelector<HTMLButtonElement>("[data-pasky-code-wrap-toggle]") ?? null;
const sideways = (block: HTMLElement) => {
	const scroller = block.querySelector("pre")!.parentElement!;
	return scroller.scrollWidth - scroller.clientWidth;
};

it("only a block with long lines gets a toggle, which wraps it inside the column and back", async () => {
	const page = await componentPage();
	page.render(<Answer code={[SHORT, LONG]} />);
	const toggle = await waitFor(() => {
		const found = toggleOf(blocks()[1]);
		assert.ok(found);
		return found;
	});
	const [short, long] = blocks() as [HTMLElement, HTMLElement];
	assert.equal(toggleOf(short), null);
	assert.ok(long.offsetWidth > 500 && sideways(long) > 0, "starts wide and scrolling");
	const copy = long.querySelector("[data-copy-state]")!;
	assert.ok(toggle.getBoundingClientRect().right <= copy.getBoundingClientRect().left, "stands before Copy");

	toggle.click();
	await waitFor(() => {
		assert.equal(toggle.getAttribute("aria-pressed"), "true");
		assert.equal(long.offsetWidth, 500);
		assert.equal(sideways(long), 0);
		assert.ok(long.offsetHeight > short.offsetHeight * 2, "takes several lines");
	});
	// It keeps its toggle once the wrapped block is looked at again.
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(toggleOf(long), toggle);

	const text = long.querySelector("pre")!;
	const textEnd = text.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(text).paddingInlineEnd);
	assert.ok(textEnd <= toggle.getBoundingClientRect().left, "the wrapped text stays clear of the toggle");

	toggle.click();
	await waitFor(() => assert.ok(sideways(long) > 0));
});

it("follows the setting, and picks up a block whose lines grow long", async () => {
	const page = await componentPage();
	page.render(<Answer code={[SHORT]} />);
	await waitFor(() => assert.equal(blocks().length, 1));
	page.render(<Answer code={[LONG]} />);
	await waitFor(() => assert.equal(toggleOf(blocks()[0])?.getAttribute("aria-pressed"), "false"));
	await page.loaded();
	document.querySelector<HTMLElement>("[data-test-wrap-default]")!.click();
	await waitFor(() => {
		assert.equal(toggleOf(blocks()[0])?.getAttribute("aria-pressed"), "true");
		assert.equal(sideways(blocks()[0]!), 0);
	});
});
