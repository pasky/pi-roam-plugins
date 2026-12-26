// Headless session controller: auto-focuses the chat prompt when returning to the transcript pane,
// scrolls the transcript backlog on PageUp/PageDown from inside the prompt, and implements the
// smart single-terminal toggle command.

import { plugin, useCommand, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { type SideCommandsProps, useOpenConversation, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef } from "react";
import { FocusPrompt, NextResponse, PreviousResponse, ToggleTerminal } from "./commands.ts";
import {
	distanceFromBottom,
	distanceFromTop,
	findAnswerElements,
	findPromptInput,
	findSessionFrame,
	findTranscriptContainer,
	findTranscriptPaneBody,
	findTranscriptScroller,
	isAutocompleteOpen,
	isFocusInTerminalsPane,
	isInteractiveTarget,
	pageScrollDelta,
	pickResponseJump,
	RESPONSE_TOP_MARGIN,
	scrollTranscriptAsReader,
	terminalPaneState,
} from "./dom.ts";

const keyboardFlowWeb = plugin("pasky.keyboard-flow");

/** Hidden side-part token used solely to mount `KeyboardFlowController` inside every session's side area. */
export const KeyboardFlowPart = keyboardFlowWeb.sidePart<undefined>("flow");

/** Maximum time to wait for a newly opened/spawned Terminals pane to mount and settle. */
const TERMINAL_SETTLE_TIMEOUT_MS = 4000;

/** Maximum animation frames to steer onto a jumped-to response while PlainList lays out rows above/around it. */
const RESPONSE_STEER_FRAMES = 24;

/** Tolerance (px) for considering a steered response row settled at RESPONSE_TOP_MARGIN. */
const RESPONSE_STEER_TOLERANCE = 2;

/** Whether the current device is a touch/coarse-pointer screen where auto-focusing raises an on-screen keyboard. */
function isCoarsePointer(): boolean {
	return typeof window !== "undefined" && typeof window.matchMedia === "function"
		? window.matchMedia("(pointer: coarse)").matches
		: false;
}

/** Whether there is a non-collapsed text selection on the page (e.g. user dragged to copy from backlog). */
function hasTextSelection(): boolean {
	const selection = window.getSelection();
	return selection !== null && !selection.isCollapsed;
}

/** Headless per-session keyboard UX controller (see file header). */
export function KeyboardFlowController({ session, conversation }: SideCommandsProps<undefined>) {
	const side = useSessionSide();
	const openConversation = useOpenConversation();
	const narrow = useNarrowViewport();
	const cancelSettleRef = useRef<(() => void) | null>(null);
	const cancelSteerRef = useRef<(() => void) | null>(null);
	const steerTargetRef = useRef<HTMLElement | null>(null);

	const cancelSettle = useCallback(() => {
		cancelSettleRef.current?.();
		cancelSettleRef.current = null;
	}, []);

	const cancelSteer = useCallback(() => {
		cancelSteerRef.current?.();
		cancelSteerRef.current = null;
		steerTargetRef.current = null;
	}, []);

	useEffect(() => {
		return () => {
			cancelSettle();
			cancelSteer();
		};
	}, [cancelSettle, cancelSteer]);

	const focusChatPrompt = useCallback(() => {
		const transcript = findTranscriptContainer(session, document);
		if (transcript === null) return false;
		const prompt = findPromptInput(transcript);
		if (prompt === null) return false;
		prompt.focus({ preventScroll: true });
		return true;
	}, [session]);

	const jumpToChatPrompt = useCallback(() => {
		cancelSettle();
		openConversation?.(conversation);
		focusChatPrompt();
		requestAnimationFrame(() => {
			focusChatPrompt();
		});
	}, [cancelSettle, conversation, focusChatPrompt, openConversation]);

	const toggleTerminal = useCallback(() => {
		const frame = findSessionFrame(session, document);
		if (isFocusInTerminalsPane(document.activeElement, frame)) {
			jumpToChatPrompt();
			return;
		}
		if (side === undefined) return;
		cancelSettle();
		side.open(TerminalsPane);

		let spawned = false;
		let done = false;
		let observer: MutationObserver | null = null;
		let timer: ReturnType<typeof setTimeout> | null = null;
		let raf: number | null = null;

		const stop = () => {
			if (done) return;
			done = true;
			observer?.disconnect();
			observer = null;
			if (timer !== null) {
				clearTimeout(timer);
				timer = null;
			}
			if (raf !== null) {
				cancelAnimationFrame(raf);
				raf = null;
			}
			if (cancelSettleRef.current === stop) cancelSettleRef.current = null;
		};
		cancelSettleRef.current = stop;

		const check = () => {
			if (done) return;
			const currentFrame = findSessionFrame(session, document);
			if (currentFrame === null) return;
			const state = terminalPaneState(currentFrame);
			switch (state.kind) {
				case "running":
					if (!narrow && !isCoarsePointer()) state.input.focus({ preventScroll: true });
					stop();
					return;
				case "empty":
					if (!spawned) {
						spawned = true;
						state.newButton.click();
					}
					return;
				case "ended":
				case "unavailable":
					stop();
					return;
				case "none":
				case "loading":
					return;
			}
		};

		const observeRoot = frame ?? document.body;
		observer = new MutationObserver(check);
		observer.observe(observeRoot, { childList: true, subtree: true, attributes: true });
		timer = setTimeout(stop, TERMINAL_SETTLE_TIMEOUT_MS);
		raf = requestAnimationFrame(check);
	}, [cancelSettle, jumpToChatPrompt, narrow, session, side]);

	const steerToRow = useCallback(
		(scroller: HTMLElement, pane: ParentNode, target: HTMLElement, key: "PageUp" | "PageDown") => {
			cancelSteer();
			steerTargetRef.current = target;
			let frameCount = 0;
			let still = 0;
			let raf: number | null = null;
			let stopped = false;

			const stop = () => {
				if (stopped) return;
				stopped = true;
				if (raf !== null) {
					cancelAnimationFrame(raf);
					raf = null;
				}
				scroller.removeEventListener("wheel", stop);
				scroller.removeEventListener("pointerdown", stop);
				scroller.removeEventListener("touchstart", stop);
				if (cancelSteerRef.current === stop) cancelSteerRef.current = null;
				if (steerTargetRef.current === target) steerTargetRef.current = null;
			};

			cancelSteerRef.current = stop;
			scroller.addEventListener("wheel", stop, { passive: true, once: true });
			scroller.addEventListener("pointerdown", stop, { passive: true, once: true });
			scroller.addEventListener("touchstart", stop, { passive: true, once: true });

			const step = () => {
				if (stopped || !target.isConnected) {
					stop();
					return;
				}
				const delta =
					target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - RESPONSE_TOP_MARGIN;
				const atTopLimit = delta < -RESPONSE_STEER_TOLERANCE && distanceFromTop(scroller) <= 1;
				const atBottomLimit = delta > RESPONSE_STEER_TOLERANCE && distanceFromBottom(scroller) <= 1;
				if (atTopLimit || atBottomLimit) {
					stop();
					return;
				}
				if (Math.abs(delta) <= RESPONSE_STEER_TOLERANCE) {
					still += 1;
					if (still >= 2 || frameCount >= RESPONSE_STEER_FRAMES) {
						stop();
						return;
					}
				} else {
					still = 0;
					scrollTranscriptAsReader(scroller, pane, delta, delta < 0 ? "PageUp" : key);
				}
				frameCount += 1;
				if (frameCount >= RESPONSE_STEER_FRAMES) {
					stop();
					return;
				}
				raf = requestAnimationFrame(step);
			};

			step();
		},
		[cancelSteer],
	);

	const jumpResponse = useCallback(
		(direction: "prev" | "next") => {
			const frame = findSessionFrame(session, document);
			const active = document.activeElement;
			const activePane =
				frame !== null && active instanceof Element && frame.contains(active)
					? active.closest<HTMLElement>("[data-pane-body], [data-coding-view], [data-transcript-session]")
					: null;
			const pane =
				activePane !== null && findTranscriptScroller(activePane) !== null
					? activePane
					: findTranscriptContainer(session, document);
			if (pane === null) return;
			const scroller = findTranscriptScroller(pane);
			if (scroller === null) return;

			const answers = findAnswerElements(scroller);
			const activeTarget = steerTargetRef.current;
			if (activeTarget !== null) {
				const activeIndex = answers.indexOf(activeTarget);
				if (activeIndex !== -1) {
					const nextIndex = direction === "prev" ? activeIndex - 1 : activeIndex + 1;
					const nextRow = answers[nextIndex];
					if (nextRow !== undefined) {
						steerToRow(scroller, pane, nextRow, direction === "prev" ? "PageUp" : "PageDown");
						return;
					}
					if (direction === "next") {
						cancelSteer();
						const remaining = distanceFromBottom(scroller);
						scrollTranscriptAsReader(scroller, pane, remaining + scroller.clientHeight, "PageDown");
						return;
					}
				}
			}

			const scrollerTop = scroller.getBoundingClientRect().top;
			const offsets = answers.map(
				(element) => element.getBoundingClientRect().top - scrollerTop - RESPONSE_TOP_MARGIN,
			);
			const remaining = distanceFromBottom(scroller);
			const jump = pickResponseJump(offsets, remaining, direction);
			if (jump.kind === "none") {
				cancelSteer();
				// If we're at the oldest drawn response but there's still room above, scroll up a page so
				// PlainList draws/fetches earlier rows above its KEEP_ROWS window.
				if (direction === "prev" && distanceFromTop(scroller) > 1) {
					scrollTranscriptAsReader(scroller, pane, pageScrollDelta("up", scroller.clientHeight), "PageUp");
				}
				return;
			}
			if (jump.kind === "end") {
				cancelSteer();
				scrollTranscriptAsReader(scroller, pane, remaining + scroller.clientHeight, "PageDown");
				return;
			}
			const targetRow = answers[jump.index];
			if (targetRow === undefined) return;
			steerToRow(scroller, pane, targetRow, direction === "prev" ? "PageUp" : "PageDown");
		},
		[cancelSteer, session, steerToRow],
	);

	const jumpPreviousResponse = useCallback(() => jumpResponse("prev"), [jumpResponse]);
	const jumpNextResponse = useCallback(() => jumpResponse("next"), [jumpResponse]);

	useCommand(ToggleTerminal, side === undefined ? undefined : toggleTerminal);
	useCommand(FocusPrompt, openConversation === undefined ? undefined : jumpToChatPrompt);
	useCommand(PreviousResponse, jumpPreviousResponse);
	useCommand(NextResponse, jumpNextResponse);

	// 1. Auto-focus chat prompt when focus lands on the transcript pane body (mirroring TerminalView's useFocusFromAround)
	//    or on a plain click on non-interactive transcript space without selecting text.
	useEffect(() => {
		if (narrow || isCoarsePointer()) return;

		let pressedInTranscript = false;

		const onPointerDown = (event: PointerEvent) => {
			const paneBody = findTranscriptPaneBody(session, document);
			pressedInTranscript = paneBody !== null && event.target instanceof Node && paneBody.contains(event.target);
		};

		const onPointerRelease = () => {
			pressedInTranscript = false;
		};

		const onFocus = (event: FocusEvent) => {
			if (pressedInTranscript || hasTextSelection()) return;
			const paneBody = findTranscriptPaneBody(session, document);
			if (paneBody === null || event.target !== paneBody) return;
			focusChatPrompt();
		};

		const onClick = (event: MouseEvent) => {
			if (event.button !== 0 || event.defaultPrevented || hasTextSelection()) return;
			const paneBody = findTranscriptPaneBody(session, document);
			if (paneBody === null || !(event.target instanceof Element) || !paneBody.contains(event.target)) return;
			if (isInteractiveTarget(event.target, paneBody)) return;
			focusChatPrompt();
		};

		// If focus is already sitting on the transcript pane body when this mounts, forward it immediately.
		const initialBody = findTranscriptPaneBody(session, document);
		if (initialBody !== null && document.activeElement === initialBody && !hasTextSelection()) {
			focusChatPrompt();
		}

		document.addEventListener("focus", onFocus, { capture: true });
		document.addEventListener("click", onClick);
		window.addEventListener("pointerdown", onPointerDown, { capture: true });
		window.addEventListener("pointerup", onPointerRelease, { capture: true });
		window.addEventListener("pointercancel", onPointerRelease, { capture: true });
		return () => {
			document.removeEventListener("focus", onFocus, { capture: true });
			document.removeEventListener("click", onClick);
			window.removeEventListener("pointerdown", onPointerDown, { capture: true });
			window.removeEventListener("pointerup", onPointerRelease, { capture: true });
			window.removeEventListener("pointercancel", onPointerRelease, { capture: true });
		};
	}, [focusChatPrompt, narrow, session]);

	// 2. Scroll the transcript backlog on PageUp/PageDown while typing in the chat prompt.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
			if (event.key !== "PageUp" && event.key !== "PageDown") return;
			if (!(event.target instanceof Element)) return;
			const frame = findSessionFrame(session, document);
			if (frame === null || !frame.contains(event.target)) return;
			if (event.target.closest("[data-composer-field]") === null) return;
			if (isAutocompleteOpen(event.target, document)) return;

			const pane =
				event.target.closest<HTMLElement>("[data-pane-body], [data-coding-view], [data-transcript-session]") ??
				findTranscriptContainer(session, document);
			if (pane === null) return;
			const scroller = findTranscriptScroller(pane);
			if (scroller === null) return;
			cancelSteer();
			event.preventDefault();
			const direction = event.key === "PageUp" ? "up" : "down";
			scrollTranscriptAsReader(
				scroller,
				pane,
				pageScrollDelta(direction, scroller.clientHeight),
				event.key === "PageUp" ? "PageUp" : "PageDown",
			);
		};

		document.addEventListener("keydown", onKeyDown, { capture: true });
		return () => document.removeEventListener("keydown", onKeyDown, { capture: true });
	}, [cancelSteer, session]);

	return null;
}

/** Never rendered (`opens: "open"` and nothing opens `KeyboardFlowPart`). */
export function EmptyPane() {
	return null;
}

/** Never rendered (`opens: "open"` keeps the entry out of the "+" menu). */
export function EmptyIcon() {
	return null;
}
