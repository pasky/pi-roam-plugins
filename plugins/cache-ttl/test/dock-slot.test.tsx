// Real Chromium browser test for cache-ttl dock countdown placement, composer-below collapse, and inline notice rows.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { useDockMetaSlot } from "../dock-slot.ts";
import "../cache.css";

function CacheDockFixture() {
	const ttlAnchorRef = useRef<HTMLSpanElement | null>(null);
	const ttlSlot = useDockMetaSlot(ttlAnchorRef, "cache-ttl", 20);
	const ttl = (
		<span className="pasky-cache-ttl" data-low="false">
			4m
		</span>
	);

	return (
		<div style={{ width: "360px", paddingTop: "80px" }}>
			<style>{".test-below { display: flex; margin-block-start: 8px; } .test-row { padding-block: 8px; }"}</style>
			<div className="test-row" data-row-key="e:1">
				<div data-transcript-entry="pasky.cache-ttl.notice">
					<div className="pasky-cache-inline-notice" data-kind="cacheMisses" data-pasky-cache-inline-notice="">
						<span>Cache miss after 6m idle: 42k tokens re-billed (~$0.14)</span>
					</div>
				</div>
			</div>
			<div className="test-row" data-row-key="e:2">
				<div data-transcript-entry="pasky.cache-ttl.notice" />
			</div>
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
							<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={ttlAnchorRef} />
							{ttlSlot !== null ? createPortal(ttl, ttlSlot) : ttl}
						</span>
					</div>
				</div>
			</div>
		</div>
	);
}

it("places countdown beside Share, collapses empty notice rows and composer-below", async () => {
	const page = await componentPage();
	page.render(<CacheDockFixture />);

	await waitFor(() => {
		assert.ok(document.querySelector("[data-pasky-dock-meta] .pasky-cache-ttl") !== null);
	});

	const ttlRect = document
		.querySelector<HTMLElement>("[data-pasky-dock-meta] .pasky-cache-ttl")!
		.getBoundingClientRect();
	const shareRect = document.querySelector<HTMLElement>("[data-coding-here]")!.getBoundingClientRect();
	assert.ok(Math.abs(ttlRect.top - shareRect.top) < 12, "countdown stays on same row as Share");
	assert.ok(ttlRect.right <= shareRect.left + 1, "countdown sits left of Share");
	assert.equal(document.querySelector<HTMLElement>("[data-composer-below]")!.getBoundingClientRect().height, 0);

	// Visible inline notice renders; disabled/empty notice row collapses to 0px.
	const visibleRow = document.querySelector<HTMLElement>('[data-row-key="e:1"]')!;
	const emptyRow = document.querySelector<HTMLElement>('[data-row-key="e:2"]')!;
	assert.ok(visibleRow.getBoundingClientRect().height > 0);
	assert.equal(getComputedStyle(emptyRow).display, "none");
	assert.equal(emptyRow.getBoundingClientRect().height, 0);
});
