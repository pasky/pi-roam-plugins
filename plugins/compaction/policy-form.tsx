// Settings face and Override-here make form for `pasky.compaction.policy`.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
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
import { useEffect, useState } from "react";
import { type CompactionConfig, CompactionKind, type CompactionRule, DEFAULT_COMPACTION_CONFIG } from "./contract.ts";
import { messages } from "./messages.ts";
import "./policy-form.css";

/** State fields requested when opening a `CompactionKind` settings face. */
export const READ_POLICY = ["config"] as const;

type EditableRule = {
	readonly id: number;
	readonly match: string;
	readonly reserveTokens: string;
	readonly keepRecentTokens: string;
	readonly backgroundTokens: string;
	/** Not shown in the form, kept as it is. */
	readonly enabled?: boolean | undefined;
};

let nextRuleId = 1;

/** Exported for tests. */
export function toEditable(rules: readonly CompactionRule[]): EditableRule[] {
	return rules.map((rule) => ({
		id: nextRuleId++,
		match: rule.match,
		reserveTokens: rule.reserveTokens === undefined ? "" : String(rule.reserveTokens),
		keepRecentTokens: rule.keepRecentTokens === undefined ? "" : String(rule.keepRecentTokens),
		backgroundTokens: rule.backgroundTokens === undefined ? "" : String(rule.backgroundTokens),
		enabled: rule.enabled,
	}));
}

function parseOptionalInt(raw: string): { ok: true; value?: number } | { ok: false } {
	const trimmed = raw.trim();
	if (trimmed === "") return { ok: true, value: undefined };
	if (!/^\d+$/.test(trimmed)) return { ok: false };
	const parsed = Number.parseInt(trimmed, 10);
	if (!Number.isSafeInteger(parsed) || parsed < 0) return { ok: false };
	return { ok: true, value: parsed };
}

/** Exported for tests. */
export function parseConfig(
	rows: readonly EditableRule[],
	defaultReserve: string,
	defaultKeepRecent: string,
	defaultBackground: string,
	enabled: boolean | undefined,
): { ok: true; config: CompactionConfig } | { ok: false; error: "emptyMatch" | "invalidNumber" } {
	const dRes = parseOptionalInt(defaultReserve);
	const dKeep = parseOptionalInt(defaultKeepRecent);
	const dBg = parseOptionalInt(defaultBackground);
	if (!dRes.ok || !dKeep.ok || !dBg.ok) return { ok: false, error: "invalidNumber" };

	const rules: CompactionRule[] = [];
	for (const row of rows) {
		const match = row.match.trim();
		if (match === "") return { ok: false, error: "emptyMatch" };
		const r = parseOptionalInt(row.reserveTokens);
		const k = parseOptionalInt(row.keepRecentTokens);
		const b = parseOptionalInt(row.backgroundTokens);
		if (!r.ok || !k.ok || !b.ok) return { ok: false, error: "invalidNumber" };
		rules.push({
			match,
			...(row.enabled === undefined ? {} : { enabled: row.enabled }),
			...(r.value === undefined ? {} : { reserveTokens: r.value }),
			...(k.value === undefined ? {} : { keepRecentTokens: k.value }),
			...(b.value === undefined ? {} : { backgroundTokens: b.value }),
		});
	}

	return {
		ok: true,
		config: {
			...(enabled === undefined ? {} : { enabled }),
			...(dRes.value === undefined ? {} : { reserveTokens: dRes.value }),
			...(dKeep.value === undefined ? {} : { keepRecentTokens: dKeep.value }),
			...(dBg.value === undefined ? {} : { backgroundTokens: dBg.value }),
			rules,
		},
	};
}

function PolicyFields({
	rows,
	defaultReserve,
	defaultKeepRecent,
	defaultBackground,
	canEdit,
	onRowsChange,
	onDefaultReserveChange,
	onDefaultKeepRecentChange,
	onDefaultBackgroundChange,
}: {
	readonly rows: readonly EditableRule[];
	readonly defaultReserve: string;
	readonly defaultKeepRecent: string;
	readonly defaultBackground: string;
	readonly canEdit: boolean;
	readonly onRowsChange: (next: EditableRule[]) => void;
	readonly onDefaultReserveChange: (next: string) => void;
	readonly onDefaultKeepRecentChange: (next: string) => void;
	readonly onDefaultBackgroundChange: (next: string) => void;
}) {
	const { t } = useMessages(messages);

	const updateRow = (id: number, patch: Partial<EditableRule>) => {
		onRowsChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	};

	const addRow = () => {
		onRowsChange([
			...rows,
			{ id: nextRuleId++, match: "", reserveTokens: "", keepRecentTokens: "", backgroundTokens: "" },
		]);
	};

	const removeRow = (id: number) => {
		onRowsChange(rows.filter((row) => row.id !== id));
	};

	return (
		<div className="pasky-compaction-form">
			<div className="pasky-compaction-section">
				<RowHeading>{t("rulesHeading")}</RowHeading>
				<RowNote>{t("rulesNote")}</RowNote>
				<div className="pasky-compaction-rules">
					{rows.map((row) => (
						<div className="pasky-compaction-rule" key={row.id}>
							<input
								aria-label={t("matchLabel")}
								className="pasky-compaction-input pasky-compaction-match"
								disabled={!canEdit}
								onChange={(e) => updateRow(row.id, { match: e.target.value })}
								placeholder="openai-codex/gpt-6.3-astra"
								type="text"
								value={row.match}
							/>
							<input
								aria-label={t("reserveLabel")}
								className="pasky-compaction-input pasky-compaction-num"
								disabled={!canEdit}
								inputMode="numeric"
								onChange={(e) => updateRow(row.id, { reserveTokens: e.target.value })}
								placeholder="reserve"
								type="text"
								value={row.reserveTokens}
							/>
							<input
								aria-label={t("keepRecentLabel")}
								className="pasky-compaction-input pasky-compaction-num"
								disabled={!canEdit}
								inputMode="numeric"
								onChange={(e) => updateRow(row.id, { keepRecentTokens: e.target.value })}
								placeholder="keep recent"
								type="text"
								value={row.keepRecentTokens}
							/>
							<input
								aria-label={t("backgroundLabel")}
								className="pasky-compaction-input pasky-compaction-num"
								disabled={!canEdit}
								inputMode="numeric"
								onChange={(e) => updateRow(row.id, { backgroundTokens: e.target.value })}
								placeholder="background"
								type="text"
								value={row.backgroundTokens}
							/>
							{canEdit ? (
								<IconButton
									aria-label={t("removeRule")}
									density="compact"
									hierarchy="tertiary"
									onClick={() => removeRow(row.id)}
									type="button"
								>
									<DeleteIcon />
								</IconButton>
							) : null}
						</div>
					))}
				</div>
				{canEdit ? (
					<div className="pasky-compaction-actions">
						<Button density="compact" hierarchy="tertiary" onClick={addRow} type="button">
							<AddIcon />
							{t("addRule")}
						</Button>
					</div>
				) : null}
			</div>

			<div className="pasky-compaction-section">
				<RowHeading>{t("defaultsHeading")}</RowHeading>
				<RowNote>{t("defaultsNote")}</RowNote>
				<div className="pasky-compaction-defaults">
					<input
						aria-label={t("reserveLabel")}
						className="pasky-compaction-input pasky-compaction-num"
						disabled={!canEdit}
						inputMode="numeric"
						onChange={(e) => onDefaultReserveChange(e.target.value)}
						placeholder="reserve (16384)"
						type="text"
						value={defaultReserve}
					/>
					<input
						aria-label={t("keepRecentLabel")}
						className="pasky-compaction-input pasky-compaction-num"
						disabled={!canEdit}
						inputMode="numeric"
						onChange={(e) => onDefaultKeepRecentChange(e.target.value)}
						placeholder="keep recent (20000)"
						type="text"
						value={defaultKeepRecent}
					/>
					<input
						aria-label={t("backgroundLabel")}
						className="pasky-compaction-input pasky-compaction-num"
						disabled={!canEdit}
						inputMode="numeric"
						onChange={(e) => onDefaultBackgroundChange(e.target.value)}
						placeholder="background (32768)"
						type="text"
						value={defaultBackground}
					/>
				</div>
			</div>
		</div>
	);
}

type EditCap = NonNullable<ThingSettingsProps<typeof CompactionKind, typeof READ_POLICY>["held"]["can"]["edit"]>;

function EditableCompactionSettings({ edit, saved }: { readonly edit: EditCap; readonly saved: CompactionConfig }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [rows, setRows] = useState<EditableRule[]>(() => toEditable(saved.rules));
	const [defaultReserve, setDefaultReserve] = useState(() =>
		saved.reserveTokens === undefined ? "" : String(saved.reserveTokens),
	);
	const [defaultKeepRecent, setDefaultKeepRecent] = useState(() =>
		saved.keepRecentTokens === undefined ? "" : String(saved.keepRecentTokens),
	);
	const [defaultBackground, setDefaultBackground] = useState(() =>
		saved.backgroundTokens === undefined ? "" : String(saved.backgroundTokens),
	);
	const [dirty, setDirty] = useState(false);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | undefined>(undefined);
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		if (dirty) return;
		setRows(toEditable(saved.rules));
		setDefaultReserve(saved.reserveTokens === undefined ? "" : String(saved.reserveTokens));
		setDefaultKeepRecent(saved.keepRecentTokens === undefined ? "" : String(saved.keepRecentTokens));
		setDefaultBackground(saved.backgroundTokens === undefined ? "" : String(saved.backgroundTokens));
	}, [saved, dirty]);

	const parsed = parseConfig(rows, defaultReserve, defaultKeepRecent, defaultBackground, saved.enabled);
	const validationError = parsed.ok ? undefined : t(parsed.error);

	const commit = async () => {
		if (!parsed.ok) {
			setSaveError(t(parsed.error));
			return;
		}
		setSaving(true);
		setSaveError(undefined);
		const result = await action.run((ctx) => edit.set({ config: parsed.config }, ctx));
		setSaving(false);
		if (result.kind === "failed") {
			setSaveError(result.error);
			return;
		}
		setDirty(false);
		setSavedNotice(true);
	};

	return (
		<div className="pasky-compaction-form">
			{saveError === undefined ? null : <ErrorLine text={saveError} />}
			<PolicyFields
				canEdit
				defaultBackground={defaultBackground}
				defaultKeepRecent={defaultKeepRecent}
				defaultReserve={defaultReserve}
				onDefaultBackgroundChange={(v) => {
					setDirty(true);
					setSavedNotice(false);
					setDefaultBackground(v);
				}}
				onDefaultKeepRecentChange={(v) => {
					setDirty(true);
					setSavedNotice(false);
					setDefaultKeepRecent(v);
				}}
				onDefaultReserveChange={(v) => {
					setDirty(true);
					setSavedNotice(false);
					setDefaultReserve(v);
				}}
				onRowsChange={(next) => {
					setDirty(true);
					setSavedNotice(false);
					setRows(next);
				}}
				rows={rows}
			/>
			<div className="pasky-compaction-footer">
				<Button
					density="compact"
					disabled={saving || validationError !== undefined || !dirty}
					hierarchy="primary"
					onClick={() => void commit()}
					type="button"
				>
					{saving ? t("saving") : t("save")}
				</Button>
				{validationError !== undefined ? <ErrorLine text={validationError} /> : null}
				{savedNotice && !dirty && !saving ? <span className="pasky-compaction-saved">{t("saved")}</span> : null}
			</div>
		</div>
	);
}

/** Settings face for `pasky.compaction.policy`. */
export function CompactionSettings({ held, readOnly }: ThingSettingsProps<typeof CompactionKind, typeof READ_POLICY>) {
	const edit = readOnly ? undefined : held.can.edit;
	const saved = held.data.config;
	if (edit === undefined) {
		return (
			<PolicyFields
				canEdit={false}
				defaultBackground={saved.backgroundTokens === undefined ? "" : String(saved.backgroundTokens)}
				defaultKeepRecent={saved.keepRecentTokens === undefined ? "" : String(saved.keepRecentTokens)}
				defaultReserve={saved.reserveTokens === undefined ? "" : String(saved.reserveTokens)}
				onDefaultBackgroundChange={() => {}}
				onDefaultKeepRecentChange={() => {}}
				onDefaultReserveChange={() => {}}
				onRowsChange={() => {}}
				rows={toEditable(saved.rules)}
			/>
		);
	}
	return <EditableCompactionSettings edit={edit} saved={saved} />;
}

function MakeForm({
	blocked,
	onState,
	initial,
}: MakeProps<{ readonly config?: CompactionConfig }> & { readonly initial: CompactionConfig }) {
	const { t } = useMessages(messages);
	const [rows, setRows] = useState<EditableRule[]>(() => toEditable(initial.rules));
	const [defaultReserve, setDefaultReserve] = useState(() =>
		initial.reserveTokens === undefined ? "" : String(initial.reserveTokens),
	);
	const [defaultKeepRecent, setDefaultKeepRecent] = useState(() =>
		initial.keepRecentTokens === undefined ? "" : String(initial.keepRecentTokens),
	);
	const [defaultBackground, setDefaultBackground] = useState(() =>
		initial.backgroundTokens === undefined ? "" : String(initial.backgroundTokens),
	);

	const parsed = parseConfig(rows, defaultReserve, defaultKeepRecent, defaultBackground, initial.enabled);
	const error = parsed.ok ? undefined : t(parsed.error);

	useMakeState(onState, () => {
		const next = parseConfig(rows, defaultReserve, defaultKeepRecent, defaultBackground, initial.enabled);
		return next.ok ? { kind: "ready", input: { config: next.config } } : { kind: "missing", line: t(next.error) };
	}, [rows, defaultReserve, defaultKeepRecent, defaultBackground, initial.enabled, t]);

	return (
		<div inert={blocked}>
			<PolicyFields
				canEdit
				defaultBackground={defaultBackground}
				defaultKeepRecent={defaultKeepRecent}
				defaultReserve={defaultReserve}
				onDefaultBackgroundChange={setDefaultBackground}
				onDefaultKeepRecentChange={setDefaultKeepRecent}
				onDefaultReserveChange={setDefaultReserve}
				onRowsChange={setRows}
				rows={rows}
			/>
			{error === undefined ? null : <ErrorLine text={error} />}
		</div>
	);
}

function MakeFromThing({
	thing,
	...props
}: MakeProps<{ readonly config?: CompactionConfig }> & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		CompactionKind,
		props.workspace,
		thing,
		READ_POLICY,
		(data) => data.config,
		DEFAULT_COMPACTION_CONFIG,
	);
	return start === undefined ? null : <MakeForm {...props} initial={start} />;
}

/** Override-here make form for `pasky.compaction.policy`. */
export function CompactionMake({ overrides, ...props }: MakeProps<{ readonly config?: CompactionConfig }>) {
	return overrides === undefined ? (
		<MakeForm {...props} initial={DEFAULT_COMPACTION_CONFIG} />
	) : (
		<MakeFromThing {...props} thing={overrides} />
	);
}
