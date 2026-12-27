// Start-screen ("What do you want to do?") footer toggle (`ComposerParts`, `slot: "footer"`):
// - Renders ONLY outside an existing session (`where.session === undefined`), leaving `StartComposer` untouched so
//   `pasky.modes`, attachments, mentions, and handover work 100% natively.
// - Remembers the last toggle state per project on the server (`SideAgentDirectory.getToggle` / `setToggle`).
// - Keyboard-only usable via `Cmd+S` / `Ctrl+S` (`ToggleSideAgent`, overriding browser Save Page while on the start
//   screen), Cmd+K, or Tab+Space/Enter on the pill.
// - Non-blockingly captures the composer's draft text right as Enter/Send fires when active, sending a short-lived
//   branch slug hint to the server so manual worktree branches get clean descriptive names.

import { Tooltip } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, useAction, useCommand, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef, useState } from "react";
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
	const editable = composerEl.querySelector<HTMLElement>('[contenteditable="true"], textarea');
	return (editable?.textContent ?? (editable as HTMLTextAreaElement | null)?.value ?? "").trim().slice(0, 400);
}

/** Mounted in every composer's `footer` slot; renders only on the new-session start screen. */
export function StartTogglePart({ where, focus }: ComposerButtonProps) {
	if (where.session !== undefined) return null;
	return <StartToggleButton focus={focus} workspace={where.workspace} />;
}

function StartToggleButton({ workspace, focus }: { readonly workspace: WorkspaceId; readonly focus: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SideAgentDirectory, DIR_PARAMS, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const api = held?.can.use;
	const action = useAction(held);

	const [enabled, setEnabled] = useState(false);
	const [loadedWorkspace, setLoadedWorkspace] = useState<WorkspaceId | undefined>(undefined);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const enabledRef = useRef(enabled);
	enabledRef.current = enabled;

	// Load remembered per-project toggle state whenever `workspace` changes.
	useEffect(() => {
		if (api === undefined) return;
		let cancelled = false;
		void action
			.run((ctx) => api.getToggle({ workspace }, ctx))
			.then((res) => {
				if (cancelled) return;
				if (res.kind === "done") {
					setEnabled(res.value.enabled);
					setLoadedWorkspace(workspace);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [api, workspace, action]);

	const toggle = useCallback(() => {
		if (api === undefined) return;
		const next = !enabledRef.current;
		setEnabled(next);
		void action
			.run((ctx) => api.setToggle({ workspace, enabled: next }, ctx))
			.then((res) => {
				if (res.kind === "done") setEnabled(res.value.enabled);
				else setEnabled(!next);
			});
		focus();
	}, [api, workspace, action, focus]);

	// Register `Cmd+S` / `Ctrl+S` through Pi Roam's command system.
	useCommand(ToggleSideAgent, api !== undefined ? toggle : undefined);

	// Capture `Cmd+S` / `Ctrl+S` directly on window while this start screen is mounted so the browser's native
	// Save Page dialog never opens even when focus is inside the contenteditable composer input.
	useEffect(() => {
		if (api === undefined) return;
		const onKeyDown = (event: KeyboardEvent) => {
			const mod = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
			if (!mod || event.altKey || event.shiftKey) return;
			if (event.key.toLowerCase() !== "s") return;
			event.preventDefault();
			event.stopPropagation();
			toggle();
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [api, toggle]);

	// Non-blockingly capture the prompt text right before StartComposer submits so the allocated branch gets a
	// descriptive kebab-case slug instead of a generic fallback.
	useEffect(() => {
		if (api === undefined) return;
		const composer = buttonRef.current?.closest("[data-composer]") ?? null;
		if (composer === null) return;

		const sendHint = () => {
			if (!enabledRef.current) return;
			const hint = readComposerDraftText(composer);
			if (hint.length === 0) return;
			void action.run((ctx) => api.setPendingHint({ workspace, hint }, ctx));
		};

		const onKeyDown = (event: Event) => {
			const ke = event as KeyboardEvent;
			if (ke.key === "Enter" && !ke.shiftKey && !ke.altKey && !ke.ctrlKey && !ke.metaKey && !ke.isComposing) {
				sendHint();
			}
		};

		const onPointerDown = (event: Event) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest('button[type="submit"], [data-composer-send]') != null) {
				sendHint();
			}
		};

		composer.addEventListener("keydown", onKeyDown, true);
		composer.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			composer.removeEventListener("keydown", onKeyDown, true);
			composer.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [api, workspace, action]);

	if (api === undefined) return null;

	const shortcutLabel = IS_MAC ? "⌘S" : "Ctrl+S";
	const tooltip = enabled ? t("toggleTooltipOn") : t("toggleTooltipOff");

	return (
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
						ref={buttonRef}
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
}
