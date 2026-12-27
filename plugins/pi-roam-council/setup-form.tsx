// Who sits in a council, who sums up and how: the form of a new one, and the same in its Settings.

import { Button, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	AddIcon,
	CloseSmallIcon,
	ErrorLine,
	InputRow,
	type MakeProps,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useMemo, useState } from "react";
import {
	type CouncilKind,
	letterOf,
	MEMBERS_MAX,
	MEMBERS_MIN,
	ROUNDS_MAX,
	type Seat,
	type Setup,
	WAITS,
} from "./contract.ts";
import styles from "./council.module.css";
import { estimate } from "./estimate.ts";
import { Face } from "./face.tsx";
import { messages } from "./messages.ts";
import { looksIn, suggested, useMemberModels } from "./on-page.ts";

/** A seat as the form has it: its model may still be missing. `key`: its own while it stands there. */
type Draft = { readonly key: number; readonly model: ModelChoice | null; readonly role: string };
type Form = Omit<Setup, "members" | "chair"> & {
	readonly members: readonly Draft[];
	/** The key of the member who sums up, or another model. */
	readonly chair: number | { readonly model: ModelChoice | null };
};

const drafted = (seats: readonly Seat[]): Draft[] => seats.map((seat, key) => ({ ...seat, key }));

const formOf = ({ members, chair, ...rest }: Setup): Form => ({
	...rest,
	members: drafted(members),
	chair: chair.kind === "member" ? chair.member : { model: chair.model },
});

/** `form` as it is stored, or which model is missing: a member's letter, or the one of who sums up. */
function setupOf({ members, chair, rounds, waitSeconds }: Form): Setup | { readonly missing: string } {
	const seats: Seat[] = [];
	for (const [at, { model, role }] of members.entries()) {
		if (model === null) return { missing: letterOf(at) };
		seats.push({ model, role: role.trim() });
	}
	const rest = { members: seats, rounds, waitSeconds };
	if (typeof chair !== "number")
		return chair.model === null ? { missing: "" } : { ...rest, chair: { kind: "model", model: chair.model } };
	const member = members.findIndex(({ key }) => key === chair);
	return { ...rest, chair: { kind: "member", member: Math.max(member, 0) } };
}

/** The letters of an average question, for the estimate before there is one. */
const QUESTION = 400;
const OTHER = "other";

type FieldsProps = {
	readonly form: Form;
	readonly onChange: (form: Form) => void;
	readonly models: Parameters<typeof ModelPicker>[0]["models"];
	/** The providers whose models can't sit here. */
	readonly left: readonly string[];
	readonly workspace: MakeProps<Setup>["workspace"];
};

function Fields({ form, onChange, models, left, workspace }: FieldsProps) {
	const { t } = useMessages(messages);
	const { members, chair } = form;
	const set = (more: Partial<Form>) => onChange({ ...form, ...more });
	const setMember = (key: number, more: Partial<Draft>) =>
		set({ members: members.map((each) => (each.key === key ? { ...each, ...more } : each)) });
	const nameOf = (model: ModelChoice | null) =>
		models?.find(({ provider }) => provider === model?.provider)?.models.find((each) => each.model === model?.model)
			?.name ?? model?.model;
	const add = () => {
		const last = members.at(-1)!;
		const key = Math.max(...members.map((each) => each.key)) + 1;
		set({ members: [...members, { key, model: last.model, role: "" }] });
	};
	const setup = setupOf(form);
	const cost =
		"missing" in setup || models === undefined
			? undefined
			: estimate(setup, looksIn(setup, models), setup.rounds, QUESTION);
	return (
		<Stack className={styles.form} data-council-form="" gap="medium">
			<div>
				<RowHeading>{t("members")}</RowHeading>
				<RowNote>{t("membersHint")}</RowNote>
				{left.length === 0 ? null : (
					<RowNote data={{ "data-council-left": "" }}>{t("leftOut", left.join(", "))}</RowNote>
				)}
			</div>
			{members.map(({ key, model, role }, at) => (
				<section aria-label={t("member", letterOf(at))} className={styles.seat} data-council-seat={at} key={key}>
					<div className={styles.seatHead}>
						<Face member={at} />
						<span className={styles.seatName}>{t("member", letterOf(at))}</span>
						{members.length > MEMBERS_MIN ? (
							<IconButton
								aria-label={t("removeMember", letterOf(at))}
								density="compact"
								hierarchy="tertiary"
								onClick={() =>
									set({
										members: members.filter((each) => each.key !== key),
										...(chair === key ? { chair: members.find((each) => each.key !== key)!.key } : {}),
									})
								}
							>
								<CloseSmallIcon />
							</IconButton>
						) : null}
					</div>
					<RowList>
						<ModelPicker
							addProvidersAt={workspace}
							models={models}
							onChange={(next) => setMember(key, { model: next })}
							value={model}
							variant="rows"
						/>
						<InputRow
							label={t("role")}
							onChange={(next) => setMember(key, { role: next.slice(0, 500) })}
							placeholder={t("roleSuch", at)}
							value={role}
						/>
					</RowList>
				</section>
			))}
			{members.length < MEMBERS_MAX ? (
				<Button className={styles.start} hierarchy="tertiary" iconStart={<AddIcon />} onClick={add}>
					{t("addMember")}
				</Button>
			) : null}
			<RowList>
				<PickRow
					data={{ "data-council-chair": "" }}
					label={t("chair")}
					onPick={(picked) => set({ chair: picked === OTHER ? { model: null } : Number(picked) })}
					options={[
						...members.map(({ key, model }, at) => ({
							value: String(key),
							label: [letterOf(at), nameOf(model)].filter(Boolean).join(" · "),
						})),
						{ value: OTHER, label: t("chairOther") },
					]}
					value={typeof chair === "number" ? String(chair) : OTHER}
				/>
				{typeof chair === "number" ? null : (
					<ModelPicker
						addProvidersAt={workspace}
						models={models}
						onChange={(model) => set({ chair: { model } })}
						value={chair.model}
						variant="rows"
					/>
				)}
				<PickRow
					description={t("roundsHint")}
					label={t("rounds")}
					onPick={(picked) => set({ rounds: Number(picked) })}
					options={Array.from({ length: ROUNDS_MAX }, (_, at) => ({
						value: String(at + 1),
						label: String(at + 1),
					}))}
					value={String(form.rounds)}
				/>
				<PickRow
					label={t("wait")}
					onPick={(picked) => set({ waitSeconds: Number(picked) })}
					options={[...new Set([...WAITS.map((minutes) => minutes * 60), form.waitSeconds])]
						.sort((a, b) => a - b)
						.map((seconds) => ({ value: String(seconds), label: t("minutes", seconds / 60) }))}
					value={String(form.waitSeconds)}
				/>
			</RowList>
			{cost === undefined ? null : (
				<Text className={styles.quiet} data-council-estimate="">
					{t("estimate", cost.calls, cost.cost, cost.unpriced)}
				</Text>
			)}
		</Stack>
	);
}

/** What is missing in `setup`, in words. */
const useMissing = () => {
	const { t } = useMessages(messages);
	return useCallback((letter: string) => (letter === "" ? t("needChair") : t("needModel", letter)), [t]);
};

export function CouncilMake({ workspace, blocked, onState }: MakeProps<Setup>) {
	const { t } = useMessages(messages);
	const missing = useMissing();
	const models = useMemberModels(workspace);
	const rows = models.kind === "ready" ? models.rows : undefined;
	const [form, setForm] = useState<Form>();
	// The models once they are there, unless something was picked before.
	const first = useMemo((): Form | undefined => {
		const seats = rows === undefined ? [] : suggested(rows);
		return seats.length === 0 ? undefined : { members: drafted(seats), chair: 0, rounds: 2, waitSeconds: 300 };
	}, [rows]);
	const shown = form ?? first;
	useMakeState(onState, () => {
		if (models.kind === "loading") return { kind: "waiting" };
		if (shown === undefined)
			return { kind: "missing", line: models.kind === "failed" ? models.error : t("noModels") };
		const setup = setupOf(shown);
		return "missing" in setup ? { kind: "missing", line: missing(setup.missing) } : { kind: "ready", input: setup };
	}, [models, shown, t, missing]);
	if (shown === undefined) return models.kind === "loading" ? null : <Text>{t("noModels")}</Text>;
	return (
		<div inert={blocked}>
			<Fields
				form={shown}
				left={models.kind === "ready" ? models.left : []}
				models={rows}
				onChange={setForm}
				workspace={workspace}
			/>
		</div>
	);
}

export const SETTINGS_READ = ["setup"] as const;

export function CouncilSettings({
	held,
	workspace,
	readOnly,
}: ThingSettingsProps<typeof CouncilKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const missing = useMissing();
	const models = useMemberModels(workspace);
	const saving = useAction(held);
	const { setup } = held.data;
	const [form, setForm] = useState<Form>();
	const [isSaved, setSaved] = useState(false);
	const edit = readOnly ? undefined : held.can.edit;
	const next = form === undefined ? undefined : setupOf(form);
	const save = () => {
		if (next === undefined || "missing" in next || edit === undefined) return;
		void saving
			.run((ctx) => edit.set(next, ctx))
			.then((reply) => {
				if (reply.kind !== "done") return;
				setForm(undefined);
				setSaved(true);
			});
	};
	// Drawn once the models are in, so no row moves as somebody reaches for it.
	if (models.kind === "loading") return null;
	return (
		<Stack className={styles.form} gap="medium">
			<div inert={edit === undefined || saving.pending}>
				<Fields
					form={form ?? formOf(setup)}
					left={models.kind === "ready" ? models.left : []}
					models={models.kind === "ready" ? models.rows : undefined}
					onChange={(changed) => {
						setSaved(false);
						setForm(changed);
					}}
					workspace={workspace}
				/>
			</div>
			<ErrorLine
				text={next !== undefined && "missing" in next ? missing(next.missing) : (saving.error ?? undefined)}
			/>
			{edit === undefined ? null : (
				<div className={styles.acts}>
					<Button
						data-council-save=""
						disabled={next === undefined || "missing" in next}
						hierarchy="primary"
						onClick={save}
						pending={saving.pending}
					>
						{t("save")}
					</Button>
					{isSaved ? <Text className={styles.quiet}>{t("saved")}</Text> : null}
				</div>
			)}
		</Stack>
	);
}
