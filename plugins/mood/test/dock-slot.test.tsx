// Real Chromium browser tests for dock-row placement above the composer (`useDockMetaSlot` + `mood.css`).

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ReactNode, useRef, useState } from "react";
import { useDockMetaSlot } from "../dock-slot.ts";
import "../mood.css";

function DockItemFixture({
	name,
	order,
	children,
}: {
	readonly name: string;
	readonly order: number;
	readonly children: ReactNode;
}) {
	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const slot = useDockMetaSlot(anchorRef, name, order);
	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{slot !== null ? (children === null ? null : createPortal(children, slot)) : children}
		</>
	);
}

it("places mood and siblings right of summary and left of Elevated/Share while collapsing composer-below", async () => {
	const page = await componentPage();
	let setShowRightControls: ((v: boolean) => void) | undefined;
	let setShowItems: ((v: boolean) => void) | undefined;

	function Harness() {
		const [showRightControls, setRight] = useState(false);
		const [showItems, setItems] = useState(true);
		setShowRightControls = setRight;
		setShowItems = setItems;
		return (
			<div style={{ width: "640px", paddingTop: "80px" }}>
				<style>{".test-below { display: flex; margin-block-start: 8px; }"}</style>
				<div data-main-foot="" style={{ position: "relative" }}>
					<div
						data-test-dock-line=""
						style={{
							display: "flex",
							flexWrap: "wrap",
							alignItems: "center",
							justifyContent: "flex-end",
							gap: "8px",
							position: "absolute",
							insetBlockEnd: "calc(100% + 8px)",
							insetInline: 0,
						}}
					>
						<div data-pasky-summary-slot="" style={{ display: "flex", flex: "1 1 8rem", minInlineSize: 0 }}>
							<button data-test-summary="" type="button">
								Fix mobile composer real estate
							</button>
						</div>
						{showRightControls ? (
							<>
								<button data-coding-elevated="1" type="button">
									1
								</button>
								<button data-coding-here="0" type="button">
									Share
								</button>
							</>
						) : null}
					</div>
					<div data-composer="">
						<div className="test-below" data-composer-below="">
							<span style={{ display: "contents" }}>
								<DockItemFixture name="cache-ttl" order={20}>
									{showItems ? <span data-test-ttl="">4m</span> : null}
								</DockItemFixture>
							</span>
							<span style={{ display: "contents" }}>
								<DockItemFixture name="mood" order={10}>
									{showItems ? (
										<span data-pasky-mood="" role="img" aria-label="Latest mood: 🤔">
											🤔
										</span>
									) : null}
								</DockItemFixture>
							</span>
							<span style={{ display: "contents" }}>
								<DockItemFixture name="cache-notices" order={5}>
									{showItems ? <output data-test-notice="">Cache miss: 42k tokens</output> : null}
								</DockItemFixture>
							</span>
							<span style={{ display: "contents" }}>
								<span aria-hidden="true" data-pasky-below-anchor="" hidden />
							</span>
						</div>
					</div>
				</div>
			</div>
		);
	}

	page.render(<Harness />);

	await waitFor(() => {
		assert.ok(document.querySelector("[data-pasky-dock-meta] [data-pasky-mood]") !== null);
		assert.ok(document.querySelector("[data-pasky-dock-meta] [data-test-ttl]") !== null);
		assert.ok(document.querySelector("[data-pasky-dock-meta] [data-test-notice]") !== null);
	});

	// `[data-composer-below]` collapses completely when only invisible anchors remain.
	const below = document.querySelector<HTMLElement>("[data-composer-below]")!;
	assert.equal(getComputedStyle(below).display, "none");
	assert.equal(below.getBoundingClientRect().height, 0);

	// Mount Elevated and Share asynchronously; dock-meta must stay immediately to their left.
	setShowRightControls?.(true);
	await waitFor(() => {
		const elevated = document.querySelector("[data-coding-elevated]");
		const meta = document.querySelector("[data-pasky-dock-meta]");
		assert.ok(elevated !== null && meta !== null);
		assert.equal(meta.nextElementSibling, elevated);
	});

	// Check visual left-to-right geometry: summary -> notice -> mood -> ttl -> elevated -> share.
	const summaryRect = document.querySelector("[data-test-summary]")!.getBoundingClientRect();
	const noticeRect = document.querySelector("[data-test-notice]")!.getBoundingClientRect();
	const moodRect = document.querySelector("[data-pasky-mood]")!.getBoundingClientRect();
	const ttlRect = document.querySelector("[data-test-ttl]")!.getBoundingClientRect();
	const elevatedRect = document.querySelector("[data-coding-elevated]")!.getBoundingClientRect();
	const shareRect = document.querySelector("[data-coding-here]")!.getBoundingClientRect();

	assert.ok(summaryRect.right <= noticeRect.left + 1, "summary left of notice");
	assert.ok(noticeRect.right <= moodRect.left + 1, "notice left of mood");
	assert.ok(moodRect.right <= ttlRect.left + 1, "mood left of countdown");
	assert.ok(ttlRect.right <= elevatedRect.left + 1, "countdown left of elevated");
	assert.ok(elevatedRect.right <= shareRect.left + 1, "elevated left of share");

	// When all dock items render empty, `[data-pasky-dock-meta]` hides so no stray gap remains.
	setShowItems?.(false);
	await waitFor(() => {
		const meta = document.querySelector<HTMLElement>("[data-pasky-dock-meta]")!;
		assert.equal(getComputedStyle(meta).display, "none");
	});
});

it("keeps summary, mood, countdown, and Share on one line at 360px mobile width", async () => {
	const page = await componentPage();

	page.render(
		<div style={{ width: "336px", paddingTop: "80px" }}>
			<style>{".test-below { display: flex; margin-block-start: 8px; }"}</style>
			<div data-main-foot="" style={{ position: "relative" }}>
				<div
					style={{
						display: "flex",
						flexWrap: "wrap",
						alignItems: "center",
						justifyContent: "flex-end",
						gap: "8px",
						position: "absolute",
						insetBlockEnd: "calc(100% + 8px)",
						insetInline: 0,
					}}
				>
					<div data-pasky-summary-slot="" style={{ display: "flex", flex: "1 1 4rem", minInlineSize: 0 }}>
						<button
							data-test-summary=""
							style={{
								overflow: "hidden",
								textOverflow: "ellipsis",
								whiteSpace: "nowrap",
								maxInlineSize: "100%",
							}}
							type="button"
						>
							Very long session summary title that should truncate cleanly on mobile
						</button>
					</div>
					<button data-coding-here="0" style={{ flex: "none" }} type="button">
						Share
					</button>
				</div>
				<div data-composer="">
					<div className="test-below" data-composer-below="">
						<span style={{ display: "contents" }}>
							<DockItemFixture name="mood" order={10}>
								<span data-pasky-mood="" role="img" aria-label="Latest mood: 😊">
									😊
								</span>
							</DockItemFixture>
						</span>
						<span style={{ display: "contents" }}>
							<DockItemFixture name="cache-ttl" order={20}>
								<span data-test-ttl="" style={{ whiteSpace: "nowrap" }}>
									4m30s
								</span>
							</DockItemFixture>
						</span>
					</div>
				</div>
			</div>
		</div>,
	);

	await waitFor(() => {
		assert.ok(document.querySelector("[data-pasky-dock-meta] [data-pasky-mood]") !== null);
		assert.ok(document.querySelector("[data-pasky-dock-meta] [data-test-ttl]") !== null);
	});

	const summaryRect = document.querySelector("[data-test-summary]")!.getBoundingClientRect();
	const moodRect = document.querySelector("[data-pasky-mood]")!.getBoundingClientRect();
	const ttlRect = document.querySelector("[data-test-ttl]")!.getBoundingClientRect();
	const shareRect = document.querySelector("[data-coding-here]")!.getBoundingClientRect();

	// All four sit on one horizontal row (overlapping vertical spans).
	assert.ok(Math.abs(summaryRect.top - shareRect.top) < 12, "summary and share stay on the same row");
	assert.ok(Math.abs(moodRect.top - shareRect.top) < 12, "mood and share stay on the same row");
	assert.ok(Math.abs(ttlRect.top - shareRect.top) < 12, "countdown and share stay on the same row");
	assert.ok(summaryRect.right <= moodRect.left + 1);
	assert.ok(moodRect.right <= ttlRect.left + 1);
	assert.ok(ttlRect.right <= shareRect.left + 1);
	assert.equal(document.querySelector<HTMLElement>("[data-composer-below]")!.getBoundingClientRect().height, 0);
});

it("creates and cleans up a synthetic dock line above the composer in subagent panes", async () => {
	const page = await componentPage();
	let setMounted: ((v: boolean) => void) | undefined;

	function SubagentHarness() {
		const [mounted, setM] = useState(true);
		setMounted = setM;
		return (
			<div data-subagents-pane="sub-1" style={{ width: "420px", paddingTop: "80px" }}>
				<style>{".test-below { display: flex; margin-block-start: 8px; }"}</style>
				<div data-main-foot="" style={{ position: "relative" }}>
					<div data-composer="">
						<div className="test-below" data-composer-below="">
							{mounted ? (
								<span style={{ display: "contents" }}>
									<DockItemFixture name="mood" order={10}>
										<span data-pasky-mood="" role="img" aria-label="Latest mood: 🧐">
											🧐
										</span>
									</DockItemFixture>
								</span>
							) : null}
						</div>
					</div>
				</div>
			</div>
		);
	}

	page.render(<SubagentHarness />);

	await waitFor(() => {
		const synthLine = document.querySelector("[data-pasky-dock-line]");
		assert.ok(synthLine !== null, "synthetic dock line created");
		assert.ok(synthLine.querySelector("[data-pasky-mood]") !== null, "mood portaled into synthetic dock line");
	});

	const synthLine = document.querySelector<HTMLElement>("[data-pasky-dock-line]")!;
	const composer = document.querySelector<HTMLElement>("[data-composer]")!;
	assert.equal(synthLine.nextElementSibling, composer);
	assert.equal(document.querySelector<HTMLElement>("[data-composer-below]")!.getBoundingClientRect().height, 0);

	// Unmounting the last item cleans up both `[data-pasky-dock-meta]` and `[data-pasky-dock-line]`.
	setMounted?.(false);
	await waitFor(() => {
		assert.equal(document.querySelector("[data-pasky-dock-line]"), null);
		assert.equal(document.querySelector("[data-pasky-dock-meta]"), null);
	});
});
