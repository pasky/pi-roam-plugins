// Real Chromium browser test for session-summary dock placement alongside SubagentsBar and its Popover anchor width.

import assert from "node:assert/strict";
import { it } from "node:test";
import { Popover } from "@earendil-works/elanor-react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef, useState } from "react";
import { useDockSummarySlot } from "../summary-widget.tsx";
import "../summary-widget.css";

function SummaryFixture({ onSummaryClick }: { readonly onSummaryClick: () => void }) {
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const { slot } = useDockSummarySlot(anchorRef);

	const bar = (
		<button className="pasky-summary-bar" data-pasky-summary-bar="" onClick={onSummaryClick} type="button">
			<span className="pasky-summary-badge">[2 turns]</span>
			<span className="pasky-summary-text">Fix narrow subagents popover caused by dockStart shrink</span>
		</button>
	);

	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{slot !== null ? createPortal(bar, slot) : bar}
		</>
	);
}

it("keeps SubagentsBar and its popover at full dock-start width while moving cleanly across subagent mount/unmount", async () => {
	const page = await componentPage();
	let setShowSubagents: ((v: boolean) => void) | undefined;
	let summaryClicks = 0;

	function Harness() {
		const [showSubagents, setShow] = useState(true);
		const [open, setOpen] = useState(false);
		const barRef = useRef<HTMLDivElement | null>(null);
		setShowSubagents = setShow;

		return (
			<div
				style={{
					width: "768px",
					paddingTop: "240px",
					paddingInline: "32px",
					boxSizing: "border-box",
					["--transcript-composer-hang-inset" as string]: "16px",
				}}
			>
				<style>{`
					.test-dock-line {
						display: flex;
						flex-wrap: wrap;
						align-items: center;
						justify-content: flex-end;
						gap: 8px;
						min-inline-size: 0;
						position: absolute;
						inset-block-end: calc(100% + 8px);
						inset-inline: 0;
					}
					.test-dock-start {
						flex: 1 1 11rem;
						min-inline-size: 0;
						margin-inline-end: var(--transcript-composer-hang-inset, 0px);
					}
					.test-dock-start:not(:has([data-subagents-bar])) {
						display: none;
					}
					.test-subagents-bar {
						display: flex;
						align-items: center;
						gap: 4px;
						min-inline-size: 0;
						margin-inline: calc(-1 * var(--transcript-composer-hang-inset, 0px));
					}
					.test-subagents-tray {
						inline-size: var(--anchor-width);
						max-inline-size: var(--available-width);
						box-sizing: border-box;
					}
				`}</style>
				<div data-main-foot="" style={{ position: "relative" }}>
					<div className="test-dock-line" data-test-dock-line="">
						<div className="test-dock-start" data-test-dock-start="">
							{showSubagents ? (
								<div className="test-subagents-bar" data-subagents-bar="" ref={barRef}>
									<Popover.Root onOpenChange={setOpen} open={open}>
										<Popover.Trigger data-subagents-summary="" style={{ whiteSpace: "nowrap" }} type="button">
											Subagents · 14
										</Popover.Trigger>
										<Popover.Portal>
											<Popover.Positioner align="start" anchor={barRef} side="top">
												<Popover.Popup className="test-subagents-tray" data-subagents-list="">
													<div>Subagents list</div>
												</Popover.Popup>
											</Popover.Positioner>
										</Popover.Portal>
									</Popover.Root>
								</div>
							) : null}
						</div>
						<button data-coding-here="0" style={{ flex: "none", width: "70px" }} type="button">
							Share
						</button>
					</div>
					<div data-composer="">
						<div data-composer-below="">
							<span style={{ display: "contents" }}>
								<SummaryFixture onSummaryClick={() => summaryClicks++} />
							</span>
						</div>
					</div>
				</div>
			</div>
		);
	}

	page.render(<Harness />);

	await waitFor(() => {
		const slot = document.querySelector("[data-pasky-summary-slot]");
		const bar = document.querySelector("[data-subagents-bar]");
		assert.ok(slot !== null && bar !== null);
		assert.equal(slot.parentElement, bar, "summary slot portals inside [data-subagents-bar]");
	});

	const bar = document.querySelector<HTMLElement>("[data-subagents-bar]")!;
	const chip = document.querySelector<HTMLButtonElement>("[data-subagents-summary]")!;
	const summaryBtn = document.querySelector<HTMLButtonElement>("[data-pasky-summary-bar]")!;
	const share = document.querySelector<HTMLElement>("[data-coding-here]")!;

	const barRect = bar.getBoundingClientRect();
	const chipRect = chip.getBoundingClientRect();
	const summaryRect = summaryBtn.getBoundingClientRect();
	const shareRect = share.getBoundingClientRect();

	// Bar spans the full dock-start region (well beyond the chip itself), and summary sits cleanly beside the chip.
	assert.ok(barRect.width > 550, `expected full-width subagents bar (>550px), got ${barRect.width}`);
	assert.ok(barRect.width > chipRect.width * 3, "bar must not shrink to the chip width");
	assert.ok(summaryRect.left >= chipRect.right + 6, "summary starts after the chip with a clear gap");
	assert.ok(summaryRect.right <= shareRect.left - 6, "summary stays clear of Share");

	// Clicking summary runs its handler and does not open the Subagents popover.
	summaryBtn.click();
	assert.equal(summaryClicks, 1);
	assert.equal(document.querySelector("[data-subagents-list]"), null);

	// Opening the Subagents popover measures `--anchor-width` from the full-width `[data-subagents-bar]`.
	chip.click();
	await waitFor(() => {
		const tray = document.querySelector<HTMLElement>("[data-subagents-list]");
		assert.ok(tray !== null);
		const trayWidth = Number.parseFloat(getComputedStyle(tray).inlineSize);
		assert.ok(
			Math.abs(trayWidth - barRect.width) <= 2,
			`expected popover inline-size (${trayWidth}) to match bar width (${barRect.width})`,
		);
	});

	// Clicking the summary while the popover is open closes the popover cleanly and triggers summary click.
	summaryBtn.click();
	assert.equal(summaryClicks, 2);
	await waitFor(() => {
		assert.equal(document.querySelector("[data-subagents-list]"), null);
	});

	// When all subagents are archived and `[data-subagents-bar]` unmounts, summary moves back into `.dockLine`.
	setShowSubagents?.(false);
	await waitFor(() => {
		const slot = document.querySelector("[data-pasky-summary-slot]");
		const dockLine = document.querySelector("[data-test-dock-line]");
		assert.ok(slot !== null && dockLine !== null);
		assert.equal(slot.parentElement, dockLine);
		assert.ok(slot.querySelector("[data-pasky-summary-bar]") !== null);
	});

	// When a new subagent spawns and `[data-subagents-bar]` mounts again, summary moves back inside it.
	setShowSubagents?.(true);
	await waitFor(() => {
		const slot = document.querySelector("[data-pasky-summary-slot]");
		const nextBar = document.querySelector("[data-subagents-bar]");
		assert.ok(slot !== null && nextBar !== null);
		assert.equal(slot.parentElement, nextBar);
		assert.ok(nextBar.getBoundingClientRect().width > 550);
	});
});
