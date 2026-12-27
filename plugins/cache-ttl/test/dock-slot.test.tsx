// Real Chromium browser test for cache-ttl inline dock placement, notice truncation, and composer-below collapse.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { useDockMetaSlot } from "../dock-slot.ts";
import "../cache.css";

function CacheDockFixture() {
	const noticeAnchorRef = useRef<HTMLSpanElement | null>(null);
	const ttlAnchorRef = useRef<HTMLSpanElement | null>(null);
	const noticeSlot = useDockMetaSlot(noticeAnchorRef, "cache-notices", 5);
	const ttlSlot = useDockMetaSlot(ttlAnchorRef, "cache-ttl", 20);

	const notice = (
		<output className="pasky-cache-notices">
			<span data-kind="cacheMisses" title="Cache miss after 6m idle: 42k tokens re-billed (~$0.14)">
				Cache miss after 6m idle: 42k tokens re-billed (~$0.14)
			</span>
		</output>
	);
	const ttl = (
		<span className="pasky-cache-ttl" data-low="false">
			4m
		</span>
	);

	return (
		<div style={{ containerType: "inline-size", width: "360px", paddingTop: "80px" }}>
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
					<button data-coding-here="0" style={{ flex: "none" }} type="button">
						Share
					</button>
				</div>
				<div data-composer="">
					<div className="test-below" data-composer-below="">
						<span style={{ display: "contents" }}>
							<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={noticeAnchorRef} />
							{noticeSlot !== null ? createPortal(notice, noticeSlot) : notice}
						</span>
						<span style={{ display: "contents" }}>
							<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={ttlAnchorRef} />
							{ttlSlot !== null ? createPortal(ttl, ttlSlot) : ttl}
						</span>
					</div>
				</div>
			</div>
		</div>
	);
}

it("caps inline cache notice width on 360px mobile so countdown and Share stay on the same row", async () => {
	const page = await componentPage();
	page.render(<CacheDockFixture />);

	await waitFor(() => {
		assert.ok(document.querySelector("[data-pasky-dock-meta] .pasky-cache-notices") !== null);
		assert.ok(document.querySelector("[data-pasky-dock-meta] .pasky-cache-ttl") !== null);
	});

	const noticeSpan = document.querySelector<HTMLElement>("[data-pasky-dock-meta] .pasky-cache-notices > span")!;
	const ttlEl = document.querySelector<HTMLElement>("[data-pasky-dock-meta] .pasky-cache-ttl")!;
	const shareEl = document.querySelector<HTMLElement>("[data-coding-here]")!;

	const noticeRect = noticeSpan.getBoundingClientRect();
	const ttlRect = ttlEl.getBoundingClientRect();
	const shareRect = shareEl.getBoundingClientRect();

	// Notice truncates cleanly (ellipsis block container) instead of pushing countdown/Share onto a second line.
	assert.equal(getComputedStyle(noticeSpan).display, "block");
	assert.equal(getComputedStyle(noticeSpan).textOverflow, "ellipsis");
	assert.ok(noticeSpan.scrollWidth > noticeSpan.clientWidth, "long notice ellipsizes inside mobile width cap");
	assert.ok(Math.abs(noticeRect.top - shareRect.top) < 12, "notice stays on same row as Share");
	assert.ok(Math.abs(ttlRect.top - shareRect.top) < 12, "countdown stays on same row as Share");
	assert.ok(noticeRect.right <= ttlRect.left + 1, "notice sits left of countdown");
	assert.ok(ttlRect.right <= shareRect.left + 1, "countdown sits left of Share");
	assert.equal(document.querySelector<HTMLElement>("[data-composer-below]")!.getBoundingClientRect().height, 0);
});
