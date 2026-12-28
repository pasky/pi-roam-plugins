// Preference controls in Settings → Transcript.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { CallDurations, MarginTimestamps, type ToggleMode } from "./contract.ts";
import { messages } from "./messages.ts";

const TOGGLE_VALUES: readonly ToggleMode[] = ["on", "off"];

const picker = (preference: typeof CallDurations) =>
	function Picker(named: PreferenceControlProps) {
		const [value, set] = usePreference(preference);
		const { t } = useMessages(messages);
		return (
			<PreferenceChoice
				data={{ "data-preference-choice": preference.name }}
				onPick={set}
				options={TOGGLE_VALUES.map((mode) => ({ value: mode, label: t(mode) }))}
				value={value}
				{...named}
			/>
		);
	};

export const CallDurationsPicker = picker(CallDurations);
export const MarginTimestampsPicker = picker(MarginTimestamps);
