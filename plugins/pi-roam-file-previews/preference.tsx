// The person's switch: in their own settings, under Preferences.

import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ErrorLine, SwitchRow, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { PreviewsShown } from "./plugin.ts";

const NO_READ = [] as const;

/** Whether the person wants previews: not until it is known, so none shows for a moment to a person without them. */
export function useWanted(): boolean {
	const known = useHeld(MyPreferences, { key: PreviewsShown.name }, NO_READ).kind === "ready";
	const [shown] = usePreference(PreviewsShown);
	return known && shown;
}

export function PreviewsRow({ label, description }: PreferenceControlProps) {
	const [shown, set] = usePreference(PreviewsShown);
	const action = useAction();
	return (
		<>
			<SwitchRow
				checked={shown}
				data={{ "data-file-previews-switch": "" }}
				description={description}
				label={label}
				onChange={(next) => void action.overlap((ctx) => set(next, ctx))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}
