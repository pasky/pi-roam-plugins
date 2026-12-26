// Preference controls in Settings → Transcript for preview line limits and line wrapping.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type FilePreviewLineCount,
	FilePreviewLines,
	type PreviewLineCount,
	PreviewLines,
	WrapLines,
} from "./contract.ts";
import { messages } from "./messages.ts";

const CMD_CHOICES: readonly PreviewLineCount[] = [5, 8, 12, 20];
const FILE_CHOICES: readonly FilePreviewLineCount[] = [12, 25, 40, 80];

export function PreviewLinesPicker(named: PreferenceControlProps) {
	const [lines, set] = usePreference(PreviewLines);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": PreviewLines.name }}
			onPick={set}
			options={CMD_CHOICES.map((value) => ({ value, label: t("prefOption", value) }))}
			value={lines}
			{...named}
		/>
	);
}

export function FilePreviewLinesPicker(named: PreferenceControlProps) {
	const [lines, set] = usePreference(FilePreviewLines);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": FilePreviewLines.name }}
			onPick={set}
			options={FILE_CHOICES.map((value) => ({ value, label: t("prefOption", value) }))}
			value={lines}
			{...named}
		/>
	);
}

export function WrapLinesPicker(named: PreferenceControlProps) {
	const [wrap, set] = usePreference(WrapLines);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": WrapLines.name }}
			onPick={set}
			options={[
				{ value: "off", label: t("prefOff") },
				{ value: "on", label: t("prefOn") },
			]}
			value={wrap}
			{...named}
		/>
	);
}
