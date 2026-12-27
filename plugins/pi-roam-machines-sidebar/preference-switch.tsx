// One of the sidebar's preferences as a switch in the person's settings.

import type { Preference } from "@earendil-works/pi-roam/v1";
import { ErrorLine, SwitchRow, useAction } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";

export function Switch({
	preference,
	label,
	description,
}: PreferenceControlProps & { readonly preference: Preference<boolean> }) {
	const [on, set] = usePreference(preference);
	const action = useAction();
	return (
		<>
			<SwitchRow
				checked={on}
				data={{ "data-machines-preference": preference.name }}
				description={description}
				label={label}
				onChange={(next) => void action.overlap((ctx) => set(next, ctx))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}
