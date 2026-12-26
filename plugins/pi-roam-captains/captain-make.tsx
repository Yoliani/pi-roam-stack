// The New captain form: what it is for, the machine and folder it runs on, its model, what it may do
// outside its place, and Private. It starts from the session defaults in effect there, as a new session would.

import { Field, TextArea } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { LocationChoiceOrNull } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	type MakeProps,
	PrivateChoice,
	RowList,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { AccessChoice, useNewAccess } from "./access-form.tsx";
import styles from "./captains.module.css";
import type { CaptainInput } from "./contract.ts";
import { FacePicker } from "./face-picker.tsx";
import { anyFace } from "./faces.ts";
import { messages } from "./messages.ts";

export function CaptainMake({ workspace, prefill, blocked, onState }: MakeProps<CaptainInput>) {
	const { t } = useMessages(messages);
	const models = useSessionModels(workspace, "new");
	const nearest = useNearestDefaults(workspace);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const [purpose, setPurpose] = useState(prefill?.purpose ?? "");
	// `undefined`: not chosen, the defaults' shown and sent.
	const [location, setLocation] = useState<LocationChoiceOrNull | undefined>(
		// Cast: a suggested folder may still be as typed (`~/web`); the server places it at the make.
		prefill?.location as LocationChoiceOrNull | undefined,
	);
	const [model, setModel] = useState<ModelChoice | undefined>(prefill?.model ?? undefined);
	const [face, setFace] = useState(() => prefill?.face ?? anyFace());
	const [isPrivate, setPrivate] = useState(prefill?.private ?? false);
	const access = useNewAccess(workspace);
	const { wish } = access.choice;
	const isPicking = access.choice.chosen.kind === "places";
	const shownLocation = location === undefined ? (defaults?.location ?? null) : location;
	const shownModel = model ?? defaults?.model ?? null;
	useMakeState(onState, () => {
		if (nearest.kind === "loading") return { kind: "waiting" };
		if (nearest.kind === "failed") return { kind: "missing", line: nearest.error };
		if (shownModel === null) return { kind: "missing", line: t("noModel") };
		const input = { face, purpose, location: shownLocation, model: shownModel };
		if (wish === undefined) return isPicking ? { kind: "missing", line: t("accessPick") } : { kind: "waiting" };
		// With access its place is Private anyway.
		if (wish !== null) return { kind: "ready", input: { ...input, access: wish } };
		return { kind: "ready", input: isPrivate ? { ...input, private: true } : input };
	}, [nearest, face, purpose, shownLocation, shownModel, isPrivate, wish, isPicking, t]);
	return (
		<div className={styles.make} data-captain-make="">
			<Field.Root className={styles.field}>
				<Field.Label>{t("purpose")}</Field.Label>
				<TextArea
					disabled={blocked}
					onValueChange={(value: string) => setPurpose(value)}
					rows={4}
					value={purpose}
				/>
				<Field.Description>{t("purposeHint")}</Field.Description>
			</Field.Root>
			<FacePicker disabled={blocked} onPick={setFace} value={face} />
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							look="row"
							onChange={setLocation}
							takes="choice"
							value={shownLocation}
							workspace={workspace}
						/>
					}
					data={{ "data-captain-location": "" }}
					label={t("worksIn")}
				/>
				<ModelPicker
					addProvidersAt={workspace}
					models={models.kind === "ready" ? models.rows : undefined}
					onChange={setModel}
					value={shownModel}
					variant="rows"
				/>
				{wish === null ? <PrivateChoice checked={isPrivate} onChange={setPrivate} /> : null}
			</RowList>
			<div inert={blocked}>
				<AccessChoice above={access.admins} choice={access.choice} editors={access.editors} />
			</div>
			{models.kind === "failed" ? <ErrorLine text={models.error} /> : null}
		</div>
	);
}
