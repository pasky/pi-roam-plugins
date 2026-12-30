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

function Answer({ code, width = 500 }: { readonly code: readonly string[]; readonly width?: number }) {
	return (
		<div style={{ containerType: "inline-size", width: 1000 }}>
			<div data-transcript-answer="final" style={{ width, marginInline: "auto" }}>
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

/** The plugin looks at a block as the browser reports its size or place, once a frame: a few frames later it has. */
async function settled() {
	for (let frame = 0; frame < 8; frame++) await new Promise(requestAnimationFrame);
}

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
	await settled();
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

it("offers the toggle by the text and the column alone, and keeps a pick from narrow to wide and back", async () => {
	const page = await componentPage();
	const line = ["word ".repeat(12).trim()];
	page.render(<Answer code={line} width={300} />);
	await waitFor(() => assert.ok(toggleOf(blocks()[0])));
	const block = blocks()[0]!;
	toggleOf(block)!.click();
	await waitFor(() => assert.equal(sideways(block), 0));

	page.render(<Answer code={line} width={900} />);
	await waitFor(() => assert.equal(toggleOf(block), null));

	page.render(<Answer code={line} width={300} />);
	await waitFor(() => assert.equal(toggleOf(block)?.getAttribute("aria-pressed"), "true"));

	// Around the width it just fits, coming from narrower or from wider answers the same.
	const offered = async (width: number, from: number) => {
		page.render(<Answer code={line} width={from} />);
		await settled();
		page.render(<Answer code={line} width={width} />);
		await settled();
		return toggleOf(block) !== null;
	};
	toggleOf(block)!.click();
	const text = document.createRange();
	text.selectNodeContents(block.querySelector("code")!);
	await waitFor(() => assert.equal(toggleOf(block)?.getAttribute("aria-pressed"), "false"));
	const pre = getComputedStyle(block.querySelector("pre")!);
	const fits = Math.ceil(
		text.getBoundingClientRect().width +
			Number.parseFloat(pre.paddingInlineStart) +
			Number.parseFloat(pre.paddingInlineEnd) -
			toggleOf(block)!.offsetWidth,
	);
	for (const from of [300, 900]) {
		assert.equal(await offered(fits + 2, from), false, `fits, from ${from}`);
		assert.equal(sideways(block), 0);
		assert.equal(await offered(fits - 4, from), true, `doesn't fit, from ${from}`);
	}
});

it("leaves a block alone in a row the browser skips off screen, until it is scrolled to", async () => {
	const page = await componentPage();
	page.render(
		<div data-test-scroller="" style={{ height: 300, overflow: "auto" }}>
			<div style={{ height: 6000 }} />
			<div style={{ contentVisibility: "auto", containIntrinsicBlockSize: "auto 200px" }}>
				<Answer code={[LONG]} />
			</div>
		</div>,
	);
	await waitFor(() => assert.equal(blocks().length, 1));
	await settled();
	assert.equal(toggleOf(blocks()[0]), null);
	document.querySelector("[data-test-scroller]")!.scrollTo(0, 6000);
	await waitFor(() => assert.ok(toggleOf(blocks()[0])));
});
