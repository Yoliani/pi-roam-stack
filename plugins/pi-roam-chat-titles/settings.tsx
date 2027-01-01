// Chat titles in a place's Settings: on or off, and which model writes them.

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
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useState } from "react";
import { DEFAULTS, type Models, type TitleSettings, TitlesKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const READ = ["settings"] as const;

export function TitleSettingsPart({ held, readOnly }: ThingSettingsProps<typeof TitlesKind, typeof READ>) {
	const { t } = useMessages(messages);
	const { on, model } = held.data.settings;
	const edit = readOnly ? undefined : held.can.edit;
	const saving = useAction(held);
	const { models, error } = useModels(held, held.data.settings);
	const first = models?.preferred ?? firstOf(models);
	const pick = (choice: TitleSettings["model"]) =>
		edit && void saving.run((ctx) => edit.setModel({ model: choice }, ctx));
	return (
		<Stack data-titles-settings gap="xxSmall">
			<RowNote data={{ "data-titles-sent": "" }}>{t("sent")}</RowNote>
			<RowList>
				<SwitchRow
					checked={on}
					data={{ "data-titles-on": "" }}
					disabled={saving.pending}
					label={t("on")}
					onChange={edit && ((now) => void saving.run((ctx) => edit.setOn({ on: now }, ctx)))}
				/>
				{on && models !== undefined ? (
					<>
						<SwitchRow
							checked={model === null}
							data={{ "data-titles-preferred": "" }}
							description={
								models.preferred === null
									? t("ownLine")
									: t("preferredLine", models.preferred.name, models.preferred.providerName)
							}
							// Off starts from a model there is.
							disabled={saving.pending || (model === null && first === undefined)}
							label={t("preferred")}
							onChange={
								edit &&
								((now) => {
									if (now) pick(null);
									else if (first !== undefined)
										pick({ provider: first.provider, model: first.model, thinking: "low" });
								})
							}
						/>
						{model === null ? null : (
							<ModelPicker
								models={models.rows}
								onChange={edit && ((choice) => pick(choice))}
								value={model as Parameters<typeof ModelPicker>[0]["value"]}
								variant="rows"
							/>
						)}
					</>
				) : null}
			</RowList>
			<ErrorLine text={saving.error ?? error} />
		</Stack>
	);
}

function firstOf(models: Models | undefined) {
	const row = models?.rows.find(({ models: each }) => each.length > 0);
	return row === undefined ? undefined : { provider: row.provider, model: row.models[0]!.model };
}

/** The models to pick from, read again after each change of the settings. */
function useModels(held: ThingSettingsProps<typeof TitlesKind, typeof READ>["held"], settings: TitleSettings) {
	const { overlap, error } = useAction(held);
	const [models, setModels] = useState<Models>();
	const read = held.can.read;
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again after a change.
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

type Make = MakeProps<TitleSettings>;

/** Override here: starts from the settings it overrides. The model is picked in the made one's settings. */
export function TitleMake({ overrides, ...props }: Make) {
	return overrides === undefined ? (
		<MakeForm {...props} start={DEFAULTS} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

function FromThing({ thing, ...props }: Make & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(TitlesKind, props.workspace, thing, READ, ({ settings }) => settings, DEFAULTS);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, prefill, start }: Make & { readonly start: TitleSettings }) {
	const { t } = useMessages(messages);
	const [on, setOn] = useState(prefill?.on ?? start.on);
	useMakeState(onState, () => ({ kind: "ready", input: { ...start, ...prefill, on } }), [on, start, prefill]);
	return (
		<Stack gap="xxSmall">
			<RowNote>{t("sent")}</RowNote>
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
