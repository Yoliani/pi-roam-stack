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
import { ChangedMeanwhile } from "./changed.tsx";
import type { HeldItems } from "./key-list.tsx";
import { Machines, useMachineList } from "./machines.tsx";
import { messages } from "./messages.ts";
import type { ItemRow, Opened, Scope } from "./own.ts";
import { usePlaces, usePlacesKnown, useSaveWords, Where, WhereField } from "./places.tsx";
import { NAME_MAX, nameFrom, variablesOf, wrongLoginName } from "./rules.ts";
import styles from "./secrets.module.css";
import { UsedBy } from "./uses.tsx";

type Props = {
	readonly held: HeldItems;
	readonly row: ItemRow;
	/** Whether its text on the page is that of `row`. */
	readonly current: boolean;
};

export function LoginAgents({
	held,
	row,
	current,
	password,
}: Props & {
	/** `undefined` while its text isn't there. */
	readonly password: Opened["password"] | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [asks, setAsks] = useState(false);
	const { agents } = row;
	const machines = useMachineList();
	const placesKnown = usePlacesKnown();
	// What gives more touches its text, its places and its machines, so it waits until all of them are on the page, of the
	// row's own count, which is sent. What only takes back waits for nothing.
	const mayWiden = current && machines.kind !== "loading" && placesKnown;
	if (asks) return <ShareForm held={held} mayWiden={mayWiden} onDone={() => setAsks(false)} row={row} />;
	if (agents === null)
		return (
			<section aria-label={t("agents")} className={styles.where} data-secrets-private="">
				<h3 className={styles.label}>{t("agents")}</h3>
				<Text className={styles.muted}>{t("loginPrivate")}</Text>
				{password === undefined ? null : password === "ok" ? (
					<Button
						className={styles.choice}
						data-secrets-let=""
						disabled={!mayWiden}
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
				mayWiden={mayWiden}
				onSave={(scope, after, ctx) =>
					held.plain.share({ key: row.key, rev: after ?? row.rev, name: agents.name, scope }, ctx)
				}
				scope={agents.scope}
			/>
			<Machines
				list={machines}
				machines={agents.machines}
				mayWiden={mayWiden}
				note={t("machinesLogin")}
				onAllow={(machine, on, ctx) =>
					on
						? held.plain.allowMachine({ key: row.key, rev: row.rev, machine }, ctx)
						: held.plain.dropMachine({ key: row.key, machine }, ctx)
				}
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
function ShareForm({
	held,
	row,
	mayWiden,
	onDone,
}: Omit<Props, "current"> & { readonly mayWiden: boolean; readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const words = useSaveWords(usePlaces().places);
	/** The login as the person saw it last. */
	const [seen, setSeen] = useState(row);
	const [changed, setChanged] = useState(false);
	const { agents } = seen;
	const [name, setName] = useState(agents?.name ?? nameFrom(row.title));
	const [chosen, setChosen] = useState<Scope>();
	const [taken, setTaken] = useState(false);
	const wrong = name === "" ? undefined : wrongLoginName(name);
	// One seen before a change is answered with "changed": that shows it, so that can be pressed too.
	const ready =
		name !== "" &&
		wrong === undefined &&
		!changed &&
		(agents !== null || (chosen !== undefined && (mayWiden || seen.rev !== row.rev)));
	const save = async () => {
		if (!ready) return;
		const saved = await action.run((ctx) =>
			held.plain.share(
				{
					key: row.key,
					rev: seen.rev,
					name,
					...(agents === null && chosen !== undefined ? { scope: chosen } : {}),
				},
				ctx,
			),
		);
		if (saved.kind !== "done") return;
		if (saved.value.kind === "taken") return setTaken(true);
		if (saved.value.kind === "changed") return setChanged(true);
		onDone();
	};
	return (
		<Form aria-label={t("letAgents")} data-secrets-share="" onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="medium">
				<h3 className={styles.label}>{t("agents")}</h3>
				<Text className={styles.muted}>{t("letNote")}</Text>
				{changed ? (
					<ChangedMeanwhile
						mayKeep={mayWiden}
						onKeep={() => {
							setSeen(row);
							setChanged(false);
						}}
					>
						<Text>{row.agents === null ? t("loginPrivate") : t("formAgents", row.agents.name)}</Text>
						{row.agents === null ? null : <UsedBy of={row.agents} />}
						<Text className={styles.muted}>{t("changedAbove")}</Text>
					</ChangedMeanwhile>
				) : null}
				{agents === null ? null : <UsedBy of={agents} />}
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
