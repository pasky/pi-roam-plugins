// Preference controls in Settings → Transcript for mono prose, heading style, phosphor glow, and dark canvas.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ColumnWidth,
	type HeadingStyle,
	MonoAntialiased,
	MonoCodeWrap,
	MonoColumnWidth,
	MonoDarkCanvas,
	MonoHeadingStyle,
	MonoPhosphorGlow,
	MonoProseEnabled,
	MonoWideBlocks,
	type ToggleMode,
} from "./contract.ts";
import { messages } from "./messages.ts";

const TOGGLE_VALUES: readonly ToggleMode[] = ["on", "off"];
const HEADING_VALUES: readonly HeadingStyle[] = ["muted-hash-rule", "muted-hash", "clean"];
const COLUMN_VALUES: readonly ColumnWidth[] = ["wikipedia", "wide", "default"];

export function MonoProseEnabledPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoProseEnabled);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoProseEnabled.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoHeadingStylePicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoHeadingStyle);
	const { t } = useMessages(messages);
	const labels: Record<HeadingStyle, string> = {
		"muted-hash-rule": t("headingMutedHashRule"),
		"muted-hash": t("headingMutedHash"),
		clean: t("headingClean"),
	};
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoHeadingStyle.name }}
			onPick={set}
			options={HEADING_VALUES.map((style) => ({ value: style, label: labels[style] }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoPhosphorGlowPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoPhosphorGlow);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoPhosphorGlow.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoDarkCanvasPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoDarkCanvas);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoDarkCanvas.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoAntialiasedPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoAntialiased);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoAntialiased.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoWideBlocksPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoWideBlocks);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoWideBlocks.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoCodeWrapPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoCodeWrap);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoCodeWrap.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function MonoColumnWidthPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(MonoColumnWidth);
	const { t } = useMessages(messages);
	const labels: Record<ColumnWidth, string> = {
		default: t("columnDefault"),
		wikipedia: t("columnWikipedia"),
		wide: t("columnWide"),
	};
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": MonoColumnWidth.name }}
			onPick={set}
			options={COLUMN_VALUES.map((width) => ({ value: width, label: labels[width] }))}
			value={value}
			{...named}
		/>
	);
}
