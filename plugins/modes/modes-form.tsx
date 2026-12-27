// Settings face and Override-here make form for the `pasky.modes.modes` configuration Thing.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	AddIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	DeleteIcon,
	ErrorLine,
	type MakeProps,
	RowHeading,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useState } from "react";
import { MODE_COLORS, type ModeColor, type ModeEntry, ModesKind, type ModesList } from "./contract.ts";
import { formatModeModel, isInCycle, normalizeModeName } from "./logic.ts";
import { messages } from "./messages.ts";
import { READ_MODES, useNearestModes } from "./nearest-modes.ts";
import "./mode-footer.css";
import "./modes-form.css";

const EMPTY_MODES: ModesList = [];

type EditableRow = {
	readonly id: number;
	readonly name: string;
	readonly model: ModelChoice;
	readonly color?: ModeColor;
	readonly cycle: boolean;
};

let nextRowId = 1;

function toEditable(modes: readonly ModeEntry[]): EditableRow[] {
	return modes.map((entry) => ({
		id: nextRowId++,
		name: entry.name,
		model: entry.model,
		...(entry.color === undefined ? {} : { color: entry.color }),
		cycle: isInCycle(entry),
	}));
}

function toEntries(rows: readonly EditableRow[]): ModeEntry[] {
	return rows.map((row) => ({
		name: normalizeModeName(row.name),
		model: row.model,
		...(row.color === undefined ? {} : { color: row.color }),
		cycle: row.cycle,
	}));
}

function validateRows(
	rows: readonly EditableRow[],
): { kind: "empty" } | { kind: "duplicate"; name: string } | undefined {
	const seen = new Set<string>();
	for (const row of rows) {
		const name = normalizeModeName(row.name);
		if (name === "") return { kind: "empty" };
		const key = name.toLowerCase();
		if (seen.has(key)) return { kind: "duplicate", name };
		seen.add(key);
	}
	return undefined;
}

/** Make form for `Override here` (starts from overridden thing or nearest modes). */
export function ModesMake({ overrides, ...props }: MakeProps<{ readonly modes?: ModesList }>) {
	return overrides === undefined ? <MakeFromNearest {...props} /> : <MakeFromThing {...props} thing={overrides} />;
}

function MakeFromNearest(props: MakeProps<{ readonly modes?: ModesList }>) {
	const nearest = useNearestModes(props.workspace);
	const [start, setStart] = useState<ModesList | undefined>(undefined);
	if (start === undefined && nearest.kind === "ready") setStart(nearest.modes);
	if (start !== undefined) return <MakeForm {...props} initial={start} />;
	if (nearest.kind === "failed") return <MakeError error={nearest.error} onState={props.onState} />;
	return null;
}

function MakeFromThing({ thing, ...props }: MakeProps<{ readonly modes?: ModesList }> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		ModesKind,
		props.workspace,
		thing,
		READ_MODES,
		(data) => data.modes,
		EMPTY_MODES,
	);
	return start === undefined ? null : <MakeForm {...props} initial={start} />;
}

function MakeError({
	error,
	onState,
}: {
	readonly error: string;
	readonly onState: MakeProps<{ readonly modes?: ModesList }>["onState"];
}) {
	useMakeState(onState, () => ({ kind: "missing", line: error }), [error]);
	return <ErrorLine text={error} />;
}

function MakeForm({
	blocked,
	workspace,
	onState,
	initial,
}: MakeProps<{ readonly modes?: ModesList }> & { readonly initial: ModesList }) {
	const { t } = useMessages(messages);
	const [rows, setRows] = useState<EditableRow[]>(() => toEditable(initial));
	const issue = validateRows(rows);
	const error =
		issue === undefined
			? undefined
			: issue.kind === "empty"
				? t("emptyNameError")
				: t("duplicateNameError", issue.name);

	useMakeState(
		onState,
		() =>
			error === undefined ? { kind: "ready", input: { modes: toEntries(rows) } } : { kind: "missing", line: error },
		[rows, error],
	);

	return (
		<div inert={blocked}>
			<ModesListEditor onChange={setRows} rows={rows} workspace={workspace} />
		</div>
	);
}

/** Settings face for a Modes configuration thing. */
export function ModesSettings({ workspace, held, readOnly }: ThingSettingsProps<typeof ModesKind, typeof READ_MODES>) {
	const edit = readOnly ? undefined : held.can.edit;
	const saved = held.data.modes;
	if (edit === undefined) {
		return <ReadOnlyModes modes={saved} workspace={workspace} />;
	}
	return <EditableModesSettings edit={edit} saved={saved} workspace={workspace} />;
}

function ReadOnlyModes({ modes, workspace }: { readonly modes: ModesList; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;

	return (
		<div className="pasky-modes-editor">
			<RowNote>{t("settingsReadOnly")}</RowNote>
			<RowHeading>{t("settingsHeading")}</RowHeading>
			{modes.length === 0 ? (
				<RowNote>{t("settingsEmpty")}</RowNote>
			) : (
				modes.map((entry) => (
					<div className="pasky-modes-card" key={entry.name}>
						<div className="pasky-modes-card-top">
							<span className="pasky-modes-readonly-name">
								<span
									className="pasky-mode-dot"
									data-empty={entry.color === undefined ? "true" : "false"}
									data-pasky-swatch={entry.color}
								/>
								<span>{entry.name}</span>
								{isInCycle(entry) ? <span className="pasky-mode-cycle-tag">{t("cycleBadge")}</span> : null}
							</span>
						</div>
						<RowNote>{formatModeModel(entry.model, models)}</RowNote>
					</div>
				))
			)}
		</div>
	);
}

type EditCap = NonNullable<ThingSettingsProps<typeof ModesKind, typeof READ_MODES>["held"]["can"]["edit"]>;

function EditableModesSettings({
	edit,
	saved,
	workspace,
}: {
	readonly edit: EditCap;
	readonly saved: ModesList;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [rows, setRows] = useState<EditableRow[]>(() => toEditable(saved));
	const [dirty, setDirty] = useState(false);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | undefined>(undefined);

	// Sync external updates (e.g. saved from composer footer popover) when not locally dirty.
	useEffect(() => {
		if (!dirty) setRows(toEditable(saved));
	}, [saved, dirty]);

	const issue = validateRows(rows);
	const validationError =
		issue === undefined
			? undefined
			: issue.kind === "empty"
				? t("emptyNameError")
				: t("duplicateNameError", issue.name);

	const updateRows = (next: EditableRow[]) => {
		setRows(next);
		setDirty(true);
		setSaveError(undefined);
	};

	const commit = async () => {
		if (validationError !== undefined) {
			setSaveError(validationError);
			return;
		}
		setSaving(true);
		setSaveError(undefined);
		const result = await action.run((ctx) => edit.set({ modes: toEntries(rows) }, ctx));
		setSaving(false);
		if (result.kind === "failed") {
			setSaveError(result.error);
			return;
		}
		setDirty(false);
	};

	return (
		<div className="pasky-modes-editor">
			<RowHeading>{t("settingsHeading")}</RowHeading>
			{saveError === undefined ? null : <ErrorLine text={saveError} />}
			<ModesListEditor onChange={updateRows} rows={rows} workspace={workspace} />
			{dirty ? (
				<div className="pasky-modes-footer-bar">
					<RowNote>{validationError ?? t("unsavedChanges")}</RowNote>
					<div className="pasky-modes-footer-actions">
						<Button
							density="compact"
							disabled={saving}
							hierarchy="tertiary"
							onClick={() => {
								setRows(toEditable(saved));
								setDirty(false);
								setSaveError(undefined);
							}}
							type="button"
						>
							{t("saveCancel")}
						</Button>
						<Button
							density="compact"
							disabled={saving || validationError !== undefined}
							hierarchy="primary"
							onClick={() => void commit()}
							type="button"
						>
							{t("saveChanges")}
						</Button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** Shared editable list of modes used by both Settings and Override-here MakeForm. */
function ModesListEditor({
	rows,
	onChange,
	workspace,
}: {
	readonly rows: readonly EditableRow[];
	readonly onChange: (next: EditableRow[]) => void;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;

	const patchRow = (index: number, patch: Partial<EditableRow>) => {
		const next = [...rows];
		const target = next[index];
		if (target === undefined) return;
		next[index] = { ...target, ...patch };
		onChange(next);
	};

	const moveRow = (index: number, delta: -1 | 1) => {
		const targetIndex = index + delta;
		if (targetIndex < 0 || targetIndex >= rows.length) return;
		const next = [...rows];
		const [item] = next.splice(index, 1);
		if (item === undefined) return;
		next.splice(targetIndex, 0, item);
		onChange(next);
	};

	const removeRow = (index: number) => {
		onChange(rows.filter((_, at) => at !== index));
	};

	const addRow = () => {
		const fallback = firstOffered(models);
		if (fallback === null) return;
		onChange([
			...rows,
			{
				id: nextRowId++,
				name: "",
				model: fallback,
				cycle: true,
			},
		]);
	};

	const canAdd = firstOffered(models) !== null;

	return (
		<div className="pasky-modes-editor">
			{rows.length === 0 ? <RowNote>{t("settingsEmpty")}</RowNote> : null}
			{rows.map((row, index) => (
				<div className="pasky-modes-card" key={row.id}>
					<div className="pasky-modes-card-top">
						<span
							className="pasky-mode-dot"
							data-empty={row.color === undefined ? "true" : "false"}
							data-pasky-swatch={row.color}
						/>
						<input
							aria-label={t("modeNameLabel")}
							className="pasky-modes-name-input"
							maxLength={64}
							onChange={(event) => patchRow(index, { name: event.target.value })}
							placeholder={t("modeNamePlaceholder")}
							type="text"
							value={row.name}
						/>
						<div className="pasky-modes-card-actions">
							<IconButton
								aria-label={t("moveUp")}
								disabled={index === 0}
								hierarchy="tertiary"
								onClick={() => moveRow(index, -1)}
							>
								<ArrowUpwardIcon />
							</IconButton>
							<IconButton
								aria-label={t("moveDown")}
								disabled={index === rows.length - 1}
								hierarchy="tertiary"
								onClick={() => moveRow(index, 1)}
							>
								<ArrowDownwardIcon />
							</IconButton>
							<IconButton aria-label={t("removeMode")} hierarchy="tertiary" onClick={() => removeRow(index)}>
								<DeleteIcon />
							</IconButton>
						</div>
					</div>
					<div className="pasky-modes-picker-row">
						<ModelPicker
							addProvidersAt={workspace}
							models={models}
							onChange={(model) => patchRow(index, { model })}
							value={row.model}
							variant="field"
						/>
					</div>
					<div className="pasky-modes-meta-row">
						<fieldset
							aria-label={t("modeColorLabel")}
							className="pasky-mode-swatches pasky-mode-swatches-fieldset"
						>
							<button
								aria-label={t("colorNone")}
								className="pasky-mode-swatch-btn"
								data-none="true"
								data-selected={row.color === undefined ? "true" : "false"}
								onClick={() => patchRow(index, { color: undefined })}
								title={t("colorNone")}
								type="button"
							/>
							{MODE_COLORS.map((color) => (
								<button
									aria-label={color}
									className="pasky-mode-swatch-btn"
									data-pasky-swatch={color}
									data-selected={row.color === color ? "true" : "false"}
									key={color}
									onClick={() => patchRow(index, { color })}
									title={color}
									type="button"
								/>
							))}
						</fieldset>
						<label className="pasky-mode-cycle-label">
							<input
								checked={row.cycle}
								onChange={(event) => patchRow(index, { cycle: event.target.checked })}
								type="checkbox"
							/>
							<span>{t("modeCycleLabel")}</span>
						</label>
					</div>
				</div>
			))}
			<div>
				<Button density="compact" disabled={!canAdd} hierarchy="secondary" onClick={addRow} type="button">
					<AddIcon />
					<span>{t("addMode")}</span>
				</Button>
			</div>
		</div>
	);
}
