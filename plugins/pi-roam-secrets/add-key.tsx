// The form for a new key. A name used already in one of the places chosen is refused by the server and said here.

import { Button, Field, Form, Input, Stack } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ErrorLine, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import { EVERYWHERE, type Scope } from "./own.ts";
import { WhereField } from "./places.tsx";
import { ABOUT_MAX, NAME_MAX, wrongName } from "./rules.ts";
import styles from "./secrets.module.css";
import { ValueField } from "./value-field.tsx";

export function AddKey({
	held,
	onDone,
	onCancel,
}: {
	readonly held: HeldKeys;
	readonly onDone: (key: string) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [name, setName] = useState("");
	const [value, setValue] = useState("");
	const [about, setAbout] = useState("");
	const [scope, setScope] = useState<Scope | undefined>(EVERYWHERE);
	const [elsewhere, setElsewhere] = useState(false);
	const [taken, setTaken] = useState(false);
	const wrong = name === "" ? undefined : wrongName(name);
	const ready = name !== "" && wrong === undefined && value.trim() !== "" && scope !== undefined;

	const save = async () => {
		if (!ready) return;
		const done = await action.run((ctx) => held.plain.add({ name, value, about, scope, elsewhere }, ctx));
		if (done.kind !== "done") return;
		if (done.value.kind === "taken") return setTaken(true);
		setValue("");
		onDone(done.value.key);
	};
	return (
		<Form aria-label={t("add")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="medium">
				<Button
					className={styles.back}
					density="compact"
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={onCancel}
				>
					{t("back")}
				</Button>
				<Field.Root invalid={wrong !== undefined}>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						autoCapitalize="off"
						autoComplete="off"
						autoCorrect="off"
						// the first field of a form the person just opened.
						autoFocus
						data-secrets-name-field=""
						maxLength={NAME_MAX}
						onValueChange={(next: string) => {
							setName(next.trim());
							setTaken(false);
						}}
						spellCheck={false}
						value={name}
					/>
					<Field.Description>
						{wrong === undefined ? t("nameHint") : t(wrong === "form" ? "nameWrong" : "nameTaken")}
					</Field.Description>
				</Field.Root>
				<ValueField label={t("value")} onChange={setValue} onEnter={() => void save()} value={value} />
				<Field.Root>
					<Field.Label>{t("about")}</Field.Label>
					<Input
						autoComplete="off"
						data-secrets-about-field=""
						maxLength={ABOUT_MAX}
						onValueChange={(next: string) => setAbout(next)}
						value={about}
					/>
				</Field.Root>
				<div className={styles.where}>
					<span className={styles.label}>{t("where")}</span>
					<WhereField
						onChange={(next) => {
							setScope(next);
							setTaken(false);
						}}
						scope={scope ?? { kind: "places", places: [] }}
					/>
				</div>
				<RowList>
					<SwitchRow
						checked={elsewhere}
						data={{ "data-secrets-elsewhere": "" }}
						description={t("elsewhereHint")}
						label={t("elsewhere")}
						onChange={setElsewhere}
					/>
				</RowList>
				<ErrorLine text={taken ? t("taken", name) : action.error} />
				<div className={styles.ends}>
					<Button disabled={action.pending} hierarchy="tertiary" onClick={onCancel}>
						{t("cancel")}
					</Button>
					<Button data-secrets-save="" disabled={!ready} pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</div>
			</Stack>
		</Form>
	);
}
