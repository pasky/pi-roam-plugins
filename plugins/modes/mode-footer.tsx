// Composer footer mode switcher (`slot: "footer"`):
// - Works on the New session start screen, Main session chats, and Subagent panes via `useComposerModelBridge`.
// - Applies subtle composer box color cues (`data-pasky-mode-color` on nearest `[data-composer]`).
// - Registers `Cycle mode` (Ctrl+Space), `Select mode…`, and `Configure modes…` in the focused composer's command scope.
// - Provides click-to-pick + inline "Save current as mode…" + "Configure modes…" in a compact popover.

import { Button, Popover } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import {
	AddIcon,
	CheckIcon,
	SettingsIcon,
	useAction,
	useCommand,
	useLinks,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ConfigureModes, CycleMode, SelectMode } from "./commands.ts";
import { MODE_COLORS, type ModeColor, type ModeEntry } from "./contract.ts";
import { formatModeModel, isInCycle, matchActiveMode, nextCycleMode, normalizeModeName } from "./logic.ts";
import { messages } from "./messages.ts";
import { useComposerModelBridge } from "./model-bridge.tsx";
import { useNearestModes } from "./nearest-modes.ts";
import "./mode-footer.css";

const SETTINGS_FACE = { kind: "settings" } as const;

/** Mounted in every composer's `footer` slot (right before ModelPicker). */
export function ModeFooterPart({ where, focus }: ComposerButtonProps) {
	const anchorRef = useRef<HTMLSpanElement>(null);
	const bridge = useComposerModelBridge(anchorRef);
	const nearest = useNearestModes(where.workspace);
	const links = useLinks();
	const { t } = useMessages(messages);
	const popup = usePopup();
	const action = useAction();

	const modes = nearest.kind === "ready" ? nearest.modes : [];
	const edit = nearest.kind === "ready" ? nearest.edit : undefined;
	const thing = nearest.kind === "ready" ? nearest.thing : undefined;
	const home = nearest.kind === "ready" ? nearest.home : undefined;

	const current = bridge?.value ?? null;
	const models = bridge?.models;
	const onChange = bridge?.onChange;

	const active = useMemo(() => matchActiveMode(modes, current, models), [modes, current, models]);

	// Apply subtle composer box color cue on the nearest `[data-composer]` element.
	useLayoutEffect(() => {
		const composer = anchorRef.current?.closest("[data-composer]");
		if (composer == null) return;
		const color = active?.color;
		if (color === undefined) {
			composer.removeAttribute("data-pasky-mode-color");
		} else {
			composer.setAttribute("data-pasky-mode-color", color);
		}
		return () => {
			composer.removeAttribute("data-pasky-mode-color");
		};
	}, [active?.color]);

	const openSettings = useCallback(() => {
		if (thing === undefined) return;
		popup.onOpenChange(false);
		links.open({ kind: "thing", workspace: home ?? where.workspace, thing }, SETTINGS_FACE);
	}, [thing, home, where.workspace, links, popup]);

	const cycle = useCallback(() => {
		if (onChange === undefined) return;
		const next = nextCycleMode(modes, current, models);
		if (next !== undefined) onChange(next.model);
	}, [modes, current, models, onChange]);

	// Cycle mode (Ctrl+Space): active whenever the focused composer can change model and has cycle modes.
	const hasCycleModes = useMemo(() => modes.some(isInCycle), [modes]);
	useCommand(CycleMode, onChange !== undefined && hasCycleModes ? cycle : undefined);

	// Select mode… (Cmd+K subpage).
	useCommand(
		SelectMode,
		onChange !== undefined && modes.length > 0
			? () => ({
					page: (
						<SelectModePage
							activeName={active?.name}
							models={models}
							modes={modes}
							onPick={(entry) => {
								onChange(entry.model);
							}}
						/>
					),
				})
			: undefined,
	);

	// Configure modes… (Cmd+K).
	useCommand(ConfigureModes, thing !== undefined ? openSettings : undefined);

	// Inline "Save current as mode…" form state inside the popover.
	const [saving, setSaving] = useState(false);
	const [draftName, setDraftName] = useState("");
	const [draftColor, setDraftColor] = useState<ModeColor | undefined>(undefined);
	const [draftCycle, setDraftCycle] = useState(true);
	const [saveError, setSaveError] = useState<string | undefined>(undefined);
	const [submitting, setSubmitting] = useState(false);
	const saveInputRef = useRef<HTMLInputElement>(null);

	useLayoutEffect(() => {
		if (saving) saveInputRef.current?.focus();
	}, [saving]);

	const startSave = () => {
		setDraftName(active?.name ?? "");
		setDraftColor(active?.color);
		setDraftCycle(active === undefined ? true : isInCycle(active));
		setSaveError(undefined);
		setSaving(true);
	};

	const resetSave = () => {
		setSaving(false);
		setSaveError(undefined);
		setSubmitting(false);
	};

	const handleOpenChange = (open: boolean) => {
		if (!open) resetSave();
		popup.onOpenChange(open);
	};

	const commitSave = async () => {
		if (edit === undefined) return;
		if (current === null) {
			setSaveError(t("saveNoModel"));
			return;
		}
		const name = normalizeModeName(draftName);
		if (name === "") {
			setSaveError(t("saveNameRequired"));
			return;
		}
		setSaveError(undefined);
		setSubmitting(true);
		const entry: ModeEntry = {
			name,
			model: current,
			...(draftColor === undefined ? {} : { color: draftColor }),
			cycle: draftCycle,
		};
		const result = await action.run((ctx) => edit.upsert({ entry }, ctx));
		setSubmitting(false);
		if (result.kind === "failed") {
			setSaveError(result.error);
			return;
		}
		resetSave();
		popup.onOpenChange(false);
		focus();
	};

	// Keep an invisible anchor span mounted even while bridge is attaching so `anchorRef` can find the host container.
	const canShow = bridge !== undefined && (modes.length > 0 || edit !== undefined);
	if (!canShow) {
		return <span className="pasky-mode-anchor" ref={anchorRef} />;
	}

	const label = active?.name ?? t("customMode");

	return (
		<span className="pasky-mode-anchor" ref={anchorRef}>
			<Popover.Root onOpenChange={handleOpenChange} open={popup.open}>
				<Popover.Trigger
					aria-label={t("modeButtonAria", label)}
					className="pasky-mode-trigger"
					data-custom={active === undefined ? "true" : "false"}
					data-pasky-mode-trigger=""
					type="button"
				>
					<span className="pasky-mode-trigger-label">
						<span
							className="pasky-mode-trigger-dot"
							data-empty={active?.color === undefined ? "true" : "false"}
							data-pasky-swatch={active?.color}
						/>
						<span>{label}</span>
					</span>
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner align="start" side="top">
						<Popover.Popup className="pasky-mode-popup" data-pasky-mode-popup="">
							{saving ? (
								<form
									className="pasky-mode-save-form"
									onSubmit={(event) => {
										event.preventDefault();
										void commitSave();
									}}
								>
									<input
										className="pasky-mode-save-input"
										disabled={submitting}
										maxLength={64}
										onChange={(event) => setDraftName(event.target.value)}
										placeholder={t("saveNamePlaceholder")}
										ref={saveInputRef}
										type="text"
										value={draftName}
									/>
									<div className="pasky-mode-swatches">
										<button
											aria-label={t("colorNone")}
											className="pasky-mode-swatch-btn"
											data-none="true"
											data-selected={draftColor === undefined ? "true" : "false"}
											onClick={() => setDraftColor(undefined)}
											title={t("colorNone")}
											type="button"
										/>
										{MODE_COLORS.map((color) => (
											<button
												aria-label={color}
												className="pasky-mode-swatch-btn"
												data-pasky-swatch={color}
												data-selected={draftColor === color ? "true" : "false"}
												key={color}
												onClick={() => setDraftColor(color)}
												title={color}
												type="button"
											/>
										))}
									</div>
									<label className="pasky-mode-cycle-label">
										<input
											checked={draftCycle}
											disabled={submitting}
											onChange={(event) => setDraftCycle(event.target.checked)}
											type="checkbox"
										/>
										<span>{t("saveInCycle")}</span>
									</label>
									{saveError === undefined ? null : <div className="pasky-mode-save-error">{saveError}</div>}
									<div className="pasky-mode-save-buttons">
										<Button
											density="compact"
											disabled={submitting}
											hierarchy="tertiary"
											onClick={resetSave}
											type="button"
										>
											{t("saveCancel")}
										</Button>
										<Button density="compact" disabled={submitting} hierarchy="primary" type="submit">
											{t("saveConfirm")}
										</Button>
									</div>
								</form>
							) : (
								<>
									<div className="pasky-mode-list">
										{modes.length === 0 ? (
											<div className="pasky-mode-empty">{t("noModes")}</div>
										) : (
											modes.map((entry) => {
												const isActive = active?.name === entry.name;
												return (
													<button
														className="pasky-mode-item"
														data-active={isActive ? "true" : "false"}
														key={entry.name}
														onClick={() => {
															onChange?.(entry.model);
															popup.onOpenChange(false);
															focus();
														}}
														type="button"
													>
														<span
															className="pasky-mode-dot"
															data-empty={entry.color === undefined ? "true" : "false"}
															data-pasky-swatch={entry.color}
														/>
														<span className="pasky-mode-item-body">
															<span className="pasky-mode-item-top">
																<span className="pasky-mode-item-name">{entry.name}</span>
																{isInCycle(entry) ? (
																	<span className="pasky-mode-cycle-tag">{t("cycleBadge")}</span>
																) : null}
															</span>
															<span className="pasky-mode-item-model">
																{formatModeModel(entry.model, models)}
															</span>
														</span>
														<span className="pasky-mode-check">{isActive ? <CheckIcon /> : null}</span>
													</button>
												);
											})
										)}
									</div>
									{edit !== undefined || thing !== undefined ? <div className="pasky-mode-divider" /> : null}
									{edit !== undefined && current !== null ? (
										<button className="pasky-mode-action" onClick={startSave} type="button">
											<AddIcon />
											<span>{t("saveCurrentAction")}</span>
										</button>
									) : null}
									{thing !== undefined ? (
										<button className="pasky-mode-action" onClick={openSettings} type="button">
											<SettingsIcon />
											<span>{t("configureAction")}</span>
										</button>
									) : null}
								</>
							)}
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</span>
	);
}

/** Cmd+K page for Select mode… */
function SelectModePage({
	modes,
	activeName,
	models,
	onPick,
}: {
	readonly modes: readonly ModeEntry[];
	readonly activeName: string | undefined;
	readonly models: readonly ProviderRows[] | undefined;
	readonly onPick: (entry: ModeEntry) => void;
}) {
	const query = useCommandMenuQuery();
	const filtered = modes.filter(
		(entry) =>
			query.trim() === "" ||
			Math.max(rankLabel(query, entry.name), rankLabel(query, formatModeModel(entry.model, models))) > 0,
	);
	return (
		<CommandGroup title={messages.message("selectGroupTitle")}>
			{filtered.map((entry) => (
				<CommandItem
					hint={formatModeModel(entry.model, models)}
					icon={entry.name === activeName ? CheckIcon : undefined}
					key={entry.name}
					onPick={() => onPick(entry)}
					title={entry.name}
				/>
			))}
		</CommandGroup>
	);
}

export type { ModelChoice };
