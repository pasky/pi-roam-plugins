// Start-screen ("What do you want to do?") Side agent toggle (`ComposerParts`, `slot: "below"`):
// - Renders ONLY outside an existing session (`where.session === undefined`), leaving `StartComposer` untouched so
//   `pasky.modes`, attachments, mentions, and handover work 100% natively.
// - Portals the toggle pill into `[data-coding-start-places]` right beside the project/folder picker (keeping mode
//   and model pickers cleanly together in the composer footer).
// - Remembers the last toggle state per project on the server (`SideAgentDirectory.getToggle` / `setToggle`).
// - Keyboard-only usable via `Cmd+S` / `Ctrl+S` (`ToggleSideAgent`), Cmd+K, or Tab+Space/Enter on the pill.
// - Non-blockingly captures the composer's draft text right as Enter/Send fires when active, sending a short-lived
//   branch slug hint to the server so manual worktree branches get clean descriptive names.

import { Tooltip } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CallSplitIcon,
	createPortal,
	useAction,
	useCommand,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ToggleSideAgent } from "./commands.ts";
import { SideAgentDirectory } from "./contract.ts";
import { messages } from "./messages.ts";
import "./side-agents.css";

const DIR_PARAMS = {} as const;
const NO_READ = [] as const;

const IS_MAC = typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

/** Extract the plain text currently typed in the composer container for branch-slug hints. */
function readComposerDraftText(composerEl: Element | null): string {
	if (composerEl === null) return "";
	const editable = composerEl.querySelector<HTMLElement>('[data-message], [contenteditable="true"], textarea');
	return (editable?.textContent ?? (editable as HTMLTextAreaElement | null)?.value ?? "").trim().slice(0, 400);
}

/**
 * Find the enclosing StartComposer's `[data-coding-start-places]` ("Work on <project> in <folder>") row and mount a
 * dedicated inline slot at its end so the Side agent toggle sits right next to the folder picker.
 */
function useStartPlacesSlot(anchorRef: RefObject<HTMLSpanElement | null>): HTMLElement | null {
	const [slot, setSlot] = useState<HTMLElement | null>(null);

	useLayoutEffect(() => {
		const anchor = anchorRef.current;
		if (anchor === null) return;
		const startRoot = anchor.closest("[data-coding-start-composer]");
		if (startRoot === null) return;

		let mount: HTMLElement | null = null;
		const attach = () => {
			const places = startRoot.querySelector<HTMLElement>("[data-coding-start-places]");
			if (places === null) return false;
			if (mount !== null && mount.parentElement === places) return true;
			mount?.remove();
			mount = document.createElement("span");
			mount.className = "pasky-side-agent-where-slot";
			places.append(mount);
			setSlot(mount);
			return true;
		};

		attach();
		const observer = new MutationObserver(() => {
			if (mount === null || !mount.isConnected) attach();
		});
		observer.observe(startRoot, { childList: true, subtree: true });

		return () => {
			observer.disconnect();
			mount?.remove();
			mount = null;
			setSlot(null);
		};
	}, [anchorRef]);

	return slot;
}

/** Mounted in every composer's `below` slot; renders only on the new-session start screen. */
export function StartTogglePart({ where, focus }: ComposerButtonProps) {
	if (where.session !== undefined) return null;
	return <StartToggleButton focus={focus} workspace={where.workspace} />;
}

function StartToggleButton({ workspace, focus }: { readonly workspace: WorkspaceId; readonly focus: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SideAgentDirectory, DIR_PARAMS, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const api = held?.can.use;

	const anchorRef = useRef<HTMLSpanElement | null>(null);
	const whereSlot = useStartPlacesSlot(anchorRef);

	// Separate action handles so load, save, and hint calls never collide on single-flight `busy`.
	const loadAction = useAction(held);
	const saveAction = useAction(held);
	const hintAction = useAction(held);
	const loadRunRef = useRef(loadAction.run);
	loadRunRef.current = loadAction.run;
	const saveRunRef = useRef(saveAction.run);
	saveRunRef.current = saveAction.run;
	const hintRunRef = useRef(hintAction.run);
	hintRunRef.current = hintAction.run;

	const [enabled, setEnabled] = useState(false);
	const [loadedWorkspace, setLoadedWorkspace] = useState<WorkspaceId | undefined>(undefined);
	const enabledRef = useRef(enabled);
	enabledRef.current = enabled;

	// Monotonic mutation counter per workspace: prevents stale `getToggle` or earlier `setToggle` responses from
	// overwriting a newer user press, and coalesces rapid Cmd+S presses cleanly.
	const mutationSeqRef = useRef(0);
	const pendingDesiredRef = useRef<boolean | undefined>(undefined);
	const flushingRef = useRef(false);

	// Load remembered per-project toggle state ONLY when `workspace` or `api` readiness changes.
	useEffect(() => {
		if (api === undefined) return;
		let cancelled = false;
		const seqAtStart = ++mutationSeqRef.current;
		pendingDesiredRef.current = undefined;
		void loadRunRef
			.current((ctx) => api.getToggle({ workspace }, ctx))
			.then((res) => {
				if (cancelled || mutationSeqRef.current !== seqAtStart) return;
				if (res.kind === "done") {
					enabledRef.current = res.value.enabled;
					setEnabled(res.value.enabled);
					setLoadedWorkspace(workspace);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [api, workspace]);

	const flushSaves = useCallback(
		async (targetWorkspace: WorkspaceId) => {
			if (flushingRef.current || api === undefined) return;
			flushingRef.current = true;
			try {
				while (pendingDesiredRef.current !== undefined) {
					const desired = pendingDesiredRef.current;
					pendingDesiredRef.current = undefined;
					const seq = mutationSeqRef.current;
					const res = await saveRunRef.current((ctx) =>
						api.setToggle({ workspace: targetWorkspace, enabled: desired }, ctx),
					);
					if (res.kind === "failed" && mutationSeqRef.current === seq) {
						enabledRef.current = !desired;
						setEnabled(!desired);
					} else if (res.kind === "done" && mutationSeqRef.current === seq) {
						enabledRef.current = res.value.enabled;
						setEnabled(res.value.enabled);
					}
				}
			} finally {
				flushingRef.current = false;
			}
		},
		[api],
	);

	const toggle = useCallback(() => {
		if (api === undefined) return;
		const next = !enabledRef.current;
		enabledRef.current = next;
		mutationSeqRef.current++;
		setEnabled(next);
		pendingDesiredRef.current = next;
		void flushSaves(workspace);
		focus();
	}, [api, workspace, flushSaves, focus]);

	// Single authoritative key handler via Pi Roam's command dispatcher (`keys: ["mod+s"]`).
	useCommand(ToggleSideAgent, api !== undefined ? toggle : undefined);

	// Capture the prompt text debounced while typing AND right before StartComposer submits so the hint is already
	// on the server before StartComposer unmounts on navigation, giving manual branches a clean descriptive slug.
	useEffect(() => {
		if (api === undefined) return;
		const composer = anchorRef.current?.closest("[data-composer]") ?? null;
		if (composer === null) return;

		let debounceTimer: ReturnType<typeof setTimeout> | undefined;
		let lastSent = "";

		const sendHint = () => {
			if (!enabledRef.current) return;
			const hint = readComposerDraftText(composer);
			if (hint.length === 0 || hint === lastSent) return;
			lastSent = hint;
			void hintRunRef.current((ctx) => api.setPendingHint({ workspace, hint }, ctx));
		};

		const onInput = () => {
			if (!enabledRef.current) return;
			clearTimeout(debounceTimer);
			debounceTimer = setTimeout(sendHint, 250);
		};

		const onKeyDown = (event: Event) => {
			const ke = event as KeyboardEvent;
			if (ke.key === "Enter" && !ke.shiftKey && !ke.altKey && !ke.ctrlKey && !ke.metaKey && !ke.isComposing) {
				clearTimeout(debounceTimer);
				sendHint();
			}
		};

		const onPointerDown = (event: Event) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest('button[type="submit"], [data-composer-send]') != null) {
				clearTimeout(debounceTimer);
				sendHint();
			}
		};

		composer.addEventListener("input", onInput, true);
		composer.addEventListener("keydown", onKeyDown, true);
		composer.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			clearTimeout(debounceTimer);
			composer.removeEventListener("input", onInput, true);
			composer.removeEventListener("keydown", onKeyDown, true);
			composer.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [api, workspace]);

	const shortcutLabel = IS_MAC ? "⌘S" : "Ctrl+S";
	const tooltip = enabled ? t("toggleTooltipOn") : t("toggleTooltipOff");

	const pill =
		api === undefined ? null : (
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<button
							aria-label={t("toggleCommand")}
							aria-pressed={enabled}
							className="pasky-side-agent-toggle"
							data-active={enabled ? "true" : "false"}
							data-pasky-side-agent-toggle={loadedWorkspace === workspace ? "ready" : "loading"}
							onClick={toggle}
							type="button"
						>
							<span className="pasky-side-agent-toggle-icon">
								<CallSplitIcon />
							</span>
							<span>{t("togglePill")}</span>
							<span className="pasky-side-agent-toggle-kbd">{shortcutLabel}</span>
						</button>
					}
				/>
				<Tooltip.Portal>
					<Tooltip.Positioner sideOffset={6}>
						<Tooltip.Popup>{tooltip}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		);

	return (
		<>
			<span aria-hidden="true" data-pasky-below-anchor="" hidden ref={anchorRef} />
			{whereSlot !== null ? (pill === null ? null : createPortal(pill, whereSlot)) : pill}
		</>
	);
}
