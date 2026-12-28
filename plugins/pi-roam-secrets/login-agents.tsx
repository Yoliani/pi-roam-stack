// Whether agents may use a login: not until the owner says so here, with a name for commands and where. Then that can be
// changed, each choice saved as it is made, and taken back.

import { Button, Field, Form, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	LockIcon,
	RowList,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { HeldItems } from "./key-list.tsx";
import { Machines } from "./machines.tsx";
import { messages } from "./messages.ts";
import type { ItemRow, Opened, Scope } from "./own.ts";
import { usePlaces, useSaveWords, Where, WhereField } from "./places.tsx";
import { NAME_MAX, nameFrom, variablesOf, wrongLoginName } from "./rules.ts";
import styles from "./secrets.module.css";

type Props = { readonly held: HeldItems; readonly row: ItemRow };

export function LoginAgents({ held, row, password }: Props & { readonly password: Opened["password"] }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [asks, setAsks] = useState(false);
	const { agents } = row;
	if (asks) return <ShareForm held={held} onDone={() => setAsks(false)} row={row} />;
	if (agents === null)
		return (
			<section aria-label={t("agents")} className={styles.where} data-secrets-private="">
				<h3 className={styles.label}>{t("agents")}</h3>
				<Text className={styles.muted}>{t("loginPrivate")}</Text>
				{password === "ok" ? (
					<Button
						className={styles.choice}
						data-secrets-let=""
						hierarchy="secondary"
						onClick={() => setAsks(true)}
					>
						{t("letAgents")}
					</Button>
				) : (
					<Text data-secrets-cannot="">
						{t(password === "none" ? "passwordNone" : password === "short" ? "passwordShort" : "passwordUnseen")}
					</Text>
				)}
			</section>
		);
	return (
		<>
			<section aria-label={t("agents")} className={styles.where} data-secrets-shared={agents.name}>
				<h3 className={styles.label}>{t("agents")}</h3>
				<RowList>
					<ValueRow
						data={{ "data-secrets-login-name": "" }}
						description={t("gives", givesOf(agents.name))}
						label={<span className={styles.name}>{agents.name}</span>}
						onChoose={() => setAsks(true)}
					/>
				</RowList>
			</section>
			<Where
				label={t("whereLogin")}
				name={agents.name}
				onSave={(scope, ctx) => held.plain.share({ key: row.key, was: agents.name, name: agents.name, scope }, ctx)}
				scope={agents.scope}
			/>
			<Machines
				machines={agents.machines}
				note={t("machinesLogin")}
				onAllow={(machine, on, ctx) => held.plain.allowMachine({ key: row.key, machine, on }, ctx)}
			/>
			<RowList>
				<ActionRow
					data={{ "data-secrets-unshare": "" }}
					disabled={action.pending}
					Icon={LockIcon}
					label={t("makePrivate")}
					onChoose={() => void action.run((ctx) => held.plain.unshare({ key: row.key }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

const givesOf = (name: string): string => Object.values(variablesOf(name)).join(", ");

/** The name agents use, and, for a login that is private yet, where they may. */
function ShareForm({ held, row, onDone }: Props & { readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const words = useSaveWords(usePlaces().places);
	// As it was when the form opened.
	const [{ agents }] = useState(row);
	const [name, setName] = useState(agents?.name ?? nameFrom(row.title));
	const [chosen, setChosen] = useState<Scope>();
	const [taken, setTaken] = useState(false);
	const wrong = name === "" ? undefined : wrongLoginName(name);
	const ready = name !== "" && wrong === undefined && (agents !== null || chosen !== undefined);
	const save = async () => {
		if (!ready) return;
		const saved = await action.run((ctx) =>
			held.plain.share(
				{ key: row.key, was: agents?.name ?? null, name, ...(chosen === undefined ? {} : { scope: chosen }) },
				ctx,
			),
		);
		if (saved.kind !== "done") return;
		if (saved.value.kind === "taken") return setTaken(true);
		onDone();
	};
	return (
		<Form aria-label={t("letAgents")} data-secrets-share="" onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="medium">
				<h3 className={styles.label}>{t("agents")}</h3>
				<Text className={styles.muted}>{t("letNote")}</Text>
				<Field.Root invalid={wrong !== undefined}>
					<Field.Label>{t("nameAgents")}</Field.Label>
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
						{wrong !== undefined
							? t(wrong === "form" ? "nameWrong" : "nameTaken")
							: name === ""
								? t("nameAgentsHint")
								: t("gives", givesOf(name))}
					</Field.Description>
				</Field.Root>
				{agents !== null ? null : (
					<div className={styles.where}>
						<span className={styles.label}>{t("whereLogin")}</span>
						<WhereField
							onChange={(next) => {
								setChosen(next);
								setTaken(false);
							}}
							scope={chosen}
						/>
					</div>
				)}
				<ErrorLine text={taken ? t("taken", name) : action.error} />
				<div className={styles.ends}>
					<Button disabled={action.pending} hierarchy="tertiary" onClick={onDone}>
						{t("cancel")}
					</Button>
					<Button data-secrets-save="" disabled={!ready} pending={action.pending} type="submit">
						{agents === null ? words(chosen) : t("save")}
					</Button>
				</div>
			</Stack>
		</Form>
	);
}
