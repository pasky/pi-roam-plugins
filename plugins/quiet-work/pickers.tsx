// Preference controls in Settings → Transcript for quiet work, gentle work recess, and the scrollbar edge tick.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { QuietWorkEdgeTick, QuietWorkEnabled, QuietWorkRecess, type ToggleMode } from "./contract.ts";
import { messages } from "./messages.ts";

const TOGGLE_VALUES: readonly ToggleMode[] = ["on", "off"];

export function QuietWorkEnabledPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(QuietWorkEnabled);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": QuietWorkEnabled.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function QuietWorkRecessPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(QuietWorkRecess);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": QuietWorkRecess.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}

export function QuietWorkEdgeTickPicker(named: PreferenceControlProps) {
	const [value, set] = usePreference(QuietWorkEdgeTick);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": QuietWorkEdgeTick.name }}
			onPick={set}
			options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
			value={value}
			{...named}
		/>
	);
}
