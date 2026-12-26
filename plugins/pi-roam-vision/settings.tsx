// Vision in a place's Settings: on or off, which model looks, who gets the pictures and what one costs.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useState } from "react";
import { DEFAULTS, type Looker, type Models, VisionKind, type VisionSettings } from "./contract.ts";
import { messages } from "./messages.ts";

export const READ = ["settings"] as const;

export function VisionSettingsPart({ held, readOnly }: ThingSettingsProps<typeof VisionKind, typeof READ>) {
	const { t } = useMessages(messages);
	const { on, model } = held.data.settings;
	const edit = readOnly ? undefined : held.can.edit;
	const saving = useAction(held);
	const { models, error } = useModels(held, held.data.settings);
	const looker = models?.looker ?? null;
	// A chosen model that is gone shows as none: the picker would offer thinking levels for it.
	const chosen = model === null || looker === null ? null : { ...model, thinking: "off" as const };
	return (
		<Stack data-vision-settings gap="xxSmall">
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<SwitchRow
					checked={on}
					data={{ "data-vision-on": "" }}
					disabled={saving.pending}
					label={t("on")}
					onChange={edit && ((now) => void saving.run((ctx) => edit.setOn({ on: now }, ctx)))}
				/>
				{on && models !== undefined && (models.rows.length > 0 || model !== null) ? (
					<>
						<SwitchRow
							checked={model === null}
							data={{ "data-vision-automatic": "" }}
							description={t("automaticLine")}
							// Off starts from the model that looks now: without one there is nothing to start from.
							disabled={saving.pending || (model === null && looker === null)}
							label={t("automatic")}
							onChange={
								edit &&
								((now) =>
									void saving.run((ctx) =>
										edit.setModel(
											{
												model:
													now || looker === null
														? null
														: { provider: looker.provider, model: looker.model },
											},
											ctx,
										),
									))
							}
						/>
						{model === null ? (
							looker === null ? null : (
								<ValueRow label={t("model")} value={looker.name} />
							)
						) : (
							<ModelPicker
								models={models.rows}
								onChange={
									edit &&
									((choice) =>
										void saving.run((ctx) =>
											edit.setModel({ model: { provider: choice.provider, model: choice.model } }, ctx),
										))
								}
								value={chosen}
								variant="rows"
							/>
						)}
					</>
				) : null}
			</RowList>
			<ErrorLine text={saving.error ?? error} />
			{on ? <Where looker={looker} models={models} settled={error !== undefined} chosen={model !== null} /> : null}
		</Stack>
	);
}

/** Who gets the pictures and what one costs, or why nobody looks. */
function Where({
	looker,
	models,
	settled,
	chosen,
}: {
	readonly looker: Looker | null;
	readonly models: Models | undefined;
	readonly settled: boolean;
	readonly chosen: boolean;
}) {
	const { t } = useMessages(messages);
	if (models === undefined) return settled ? null : <RowNote>{t("looking")}</RowNote>;
	if (looker === null) return <RowNote>{t(chosen ? "gone" : "none")}</RowNote>;
	const cost = looker.perPicture === null ? t("costUnknown") : t("costs", looker.perPicture);
	return (
		<RowNote data={{ "data-vision-where": "" }}>
			{t("sentTo", looker.providerName)} {cost}
		</RowNote>
	);
}

/** The models that can see and the one that looks, read again after each change of the settings. */
function useModels(held: ThingSettingsProps<typeof VisionKind, typeof READ>["held"], settings: VisionSettings) {
	const { overlap, error } = useAction(held);
	const [models, setModels] = useState<Models>();
	const read = held.can.read;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the settings decide which model the server answers.
	useEffect(() => {
		if (read === undefined) return;
		let current = true;
		void overlap((ctx) => read.models({}, ctx)).then((result) => {
			if (current && result.kind === "done") setModels(result.value);
		});
		return () => {
			current = false;
		};
	}, [read, overlap, settings]);
	return { models, error };
}

type Make = MakeProps<VisionSettings>;

/** Override here: starts from the settings it overrides. The model is picked in the made one's settings. */
export function VisionMake({ overrides, ...props }: Make) {
	return overrides === undefined ? (
		<MakeForm {...props} start={DEFAULTS} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: Make & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(VisionKind, props.workspace, thing, READ, ({ settings }) => settings, DEFAULTS);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, prefill, start }: Make & { readonly start: VisionSettings }) {
	const { t } = useMessages(messages);
	const [on, setOn] = useState(prefill?.on ?? start.on);
	useMakeState(onState, () => ({ kind: "ready", input: { ...start, ...prefill, on } }), [on, start, prefill]);
	return (
		<Stack gap="xxSmall">
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<CheckRow
					checked={on}
					description={t("makeLater")}
					label={t("on")}
					onChange={blocked ? undefined : setOn}
				/>
			</RowList>
		</Stack>
	);
}
