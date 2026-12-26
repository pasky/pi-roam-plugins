// Settings controls for pasky.session-summary:
// - `ShowWidgetPicker`: per-person preference row in Settings → Preferences → Session summary.
// - `SessionSummarySettingsSection`: dedicated section under "Your preferences" to configure global automatic
//   summarization settings (enable/disable, model override, debounce interval, re-summarize threshold, max tokens, and
//   manual-rename protection).

import {
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	type PreferenceSectionProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useState } from "react";
import {
	DEFAULT_SUMMARY_SETTINGS,
	SessionSummaryConfig,
	ShowSummaryWidget,
	type SummarySettingsPatch,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** Per-person toggle in Settings → Preferences for showing the below-composer status bar. */
export function ShowWidgetPicker(named: PreferenceControlProps) {
	const [show, set] = usePreference(ShowSummaryWidget);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": ShowSummaryWidget.name }}
			onPick={set}
			options={[
				{ value: "off", label: t("prefOff") },
				{ value: "on", label: t("prefOn") },
			]}
			value={show}
			{...named}
		/>
	);
}

const READ_CONFIG = ["settings"] as const;

const DEBOUNCE_CHOICES = [0, 30, 60, 120, 300, 600] as const;
const THRESHOLD_CHOICES = [10_000, 20_000, 40_000, 80_000, 120_000] as const;
const MAX_TOKEN_CHOICES = [100, 200, 300, 500] as const;

/** Settings section under "Your preferences" for global session-summary configuration. */
export function SessionSummarySettingsSection(_props: PreferenceSectionProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionSummaryConfig, {}, READ_CONFIG);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const settings = held?.data.settings ?? DEFAULT_SUMMARY_SETTINGS;
	const editor = held?.can.edit;

	const [providerDraft, setProviderDraft] = useState(settings.provider);
	const [modelDraft, setModelDraft] = useState(settings.model);
	const [saveError, setSaveError] = useState<string | undefined>(undefined);

	useEffect(() => {
		setProviderDraft(settings.provider);
	}, [settings.provider]);

	useEffect(() => {
		setModelDraft(settings.model);
	}, [settings.model]);

	const save = (patch: SummarySettingsPatch) => {
		if (editor === undefined) return;
		setSaveError(undefined);
		void action
			.run((ctx) => editor.update(patch, ctx))
			.then((result) => {
				if (result.kind === "failed") setSaveError(result.error);
			});
	};

	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <ErrorLine text={hold.why} />;

	const debounceOptions = DEBOUNCE_CHOICES.map((sec) => ({
		value: String(sec),
		label: sec >= 60 && sec % 60 === 0 ? t("debounceOptionMinutes", sec / 60) : t("debounceOptionSeconds", sec),
	}));
	const thresholdOptions = THRESHOLD_CHOICES.map((tokens) => ({
		value: String(tokens),
		label: t("thresholdOptionK", Math.round(tokens / 1000)),
	}));
	const maxTokenOptions = MAX_TOKEN_CHOICES.map((tokens) => ({
		value: String(tokens),
		label: t("maxTokensOption", tokens),
	}));

	return (
		<>
			{editor === undefined ? <RowNote>{t("settingsReadOnlyNote")}</RowNote> : null}
			{saveError === undefined ? null : <ErrorLine text={saveError} />}

			<RowHeading>{t("settingsHeading")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={settings.enabled}
					description={t("settingsEnabledDesc")}
					label={t("settingsEnabledLabel")}
					onChange={editor === undefined ? undefined : (enabled) => save({ enabled })}
				/>
				<SwitchRow
					checked={settings.respectManualRename}
					description={t("settingsRespectManualDesc")}
					label={t("settingsRespectManualLabel")}
					onChange={editor === undefined ? undefined : (respectManualRename) => save({ respectManualRename })}
				/>
			</RowList>

			<RowHeading>{t("settingsModelHeading")}</RowHeading>
			<RowList>
				<InputRow
					description={t("settingsProviderDesc")}
					label={t("settingsProviderLabel")}
					onChange={setProviderDraft}
					onSubmit={() => save({ provider: providerDraft.trim() })}
					placeholder={t("settingsProviderPlaceholder")}
					value={providerDraft}
				/>
				<InputRow
					description={t("settingsModelDesc")}
					label={t("settingsModelLabel")}
					onChange={setModelDraft}
					onSubmit={() => save({ model: modelDraft.trim() })}
					placeholder={t("settingsModelPlaceholder")}
					value={modelDraft}
				/>
			</RowList>
			{editor === undefined ? null : <RowNote>{t("settingsSaveHint")}</RowNote>}

			<RowHeading>{t("settingsTimingHeading")}</RowHeading>
			<RowList>
				<PickRow
					description={t("settingsDebounceDesc")}
					label={t("settingsDebounceLabel")}
					onPick={editor === undefined ? undefined : (value) => save({ debounceSeconds: Number(value) })}
					options={debounceOptions}
					value={String(settings.debounceSeconds)}
				/>
				<PickRow
					description={t("settingsThresholdDesc")}
					label={t("settingsThresholdLabel")}
					onPick={editor === undefined ? undefined : (value) => save({ resummarizeTokenThreshold: Number(value) })}
					options={thresholdOptions}
					value={String(settings.resummarizeTokenThreshold)}
				/>
				<PickRow
					description={t("settingsMaxTokensDesc")}
					label={t("settingsMaxTokensLabel")}
					onPick={editor === undefined ? undefined : (value) => save({ maxTokens: Number(value) })}
					options={maxTokenOptions}
					value={String(settings.maxTokens)}
				/>
			</RowList>
		</>
	);
}
