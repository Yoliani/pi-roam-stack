// The form of a login or a note, for a new one and to change one. It starts with what is kept, but for the password:
// that one isn't loaded, and an empty field keeps it. If it was changed elsewhere meanwhile, nothing is saved, and the
// person sees the newer one beside what they typed.

import { Button, Field, Form, Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { ChangedMeanwhile } from "./changed.tsx";
import { Cover } from "./cover.tsx";
import type { HeldItems } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { FormStart, ItemRow, Parts } from "./own.ts";
import { PasswordField } from "./password-field.tsx";
import { usePlacesKnown } from "./places.tsx";
import { hiddenAs, LINE_MAX, NOTE_MAX, plainLine, TITLE_MAX, titled } from "./rules.ts";
import styles from "./secrets.module.css";
import { UsedBy } from "./uses.tsx";

/** Nothing for a browser or a password manager to remember, correct or fill in. */
const QUIET = {
	autoCapitalize: "off",
	autoComplete: "off",
	autoCorrect: "off",
	"data-1p-ignore": "",
	"data-lpignore": "true",
	spellCheck: false,
} as const;

const EMPTY: Parts = { website: "", username: "", password: "", note: "" };

type Props = {
	readonly held: HeldItems;
	/** Gets the key of what was saved. */
	readonly onDone: (key: string) => void;
	readonly onCancel: () => void;
};

export function AddItem({ kind, ...props }: Props & { readonly kind: ItemRow["kind"] }) {
	return <ItemForm {...props} gone={false} id={undefined} kind={kind} start={undefined} />;
}

export function ChangeItem({
	id,
	...props
}: Props & {
	readonly id: string;
	readonly kind: ItemRow["kind"];
	/** It was deleted elsewhere since. */
	readonly gone: boolean;
}) {
	const { held } = props;
	const { overlap, error } = useAction(held);
	const [start, setStart] = useState<FormStart>();
	const { plain } = held;
	useEffect(() => {
		void overlap((ctx) => plain.form({ key: id }, ctx)).then((read) => {
			if (read.kind === "done") setStart(read.value);
		});
	}, [overlap, plain, id]);
	if (start === undefined) return <ErrorLine text={error} />;
	return <ItemForm {...props} id={id} start={start} />;
}

function ItemForm({
	held,
	id,
	kind,
	gone,
	start,
	onDone,
	onCancel,
}: Props & {
	readonly id: string | undefined;
	readonly kind: ItemRow["kind"];
	readonly gone: boolean;
	readonly start: FormStart | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	/** What the person saw of it last: only that is changed, never what came after. */
	const [seen, setSeen] = useState(start);
	/** What was saved elsewhere since. */
	const [newer, setNewer] = useState<FormStart>();
	const [title, setTitle] = useState(start?.title ?? "");
	const [parts, setParts] = useState<Parts>(start === undefined ? EMPTY : partsOf(start));
	const put = (part: keyof Parts) => (value: string) => setParts((before) => ({ ...before, [part]: value }));
	const { website, username, password, note } = parts;
	// One that is gone is saved as a new one, which is private.
	const kept = gone ? undefined : seen;
	const agents = kept?.agents ?? null;
	const placesKnown = usePlacesKnown();
	const something = kind === "note" ? note.trim() !== "" : kept !== undefined || Object.values(parts).some(Boolean);
	const ready =
		titled(title) !== "" &&
		something &&
		newer === undefined &&
		plainLine(website) &&
		plainLine(username) &&
		(agents === null || password === "" || (hiddenAs(password) === "ok" && placesKnown));
	const save = async () => {
		if (!ready) return;
		const saved = await action.run(async (ctx) => {
			if (kept === undefined || id === undefined) return (await held.plain.add({ kind, title, ...parts }, ctx)).key;
			const { password: next, ...rest } = parts;
			const change = { key: id, rev: kept.rev, title, ...rest, ...(next === "" ? {} : { password: next }) };
			const answer = await held.plain.change(change, ctx);
			if (answer.kind === "saved") return answer.key;
			setNewer(await held.plain.form({ key: id }, ctx));
			return undefined;
		});
		if (saved.kind === "done" && saved.value !== undefined) onDone(saved.value);
	};
	const line = (part: "website" | "username", label: string) => (
		<Line
			data={{ [`data-secrets-${part}-field`]: "" }}
			hint={plainLine(parts[part]) ? undefined : t("unseen")}
			label={label}
			max={LINE_MAX}
			onChange={put(part)}
			value={parts[part]}
		/>
	);
	return (
		<Cover>
			<Form
				aria-label={t(start !== undefined ? "change" : kind === "login" ? "addLogin" : "addNote")}
				onFormSubmit={() => void save()}
			>
				<Stack align="stretch" gap="medium">
					{gone ? (
						<strong data-secrets-gone="" role="alert">
							{t(kind === "login" ? "goneLogin" : "goneNote")}
						</strong>
					) : newer === undefined ? null : (
						<ChangedMeanwhile
							onKeep={() => {
								setSeen(newer);
								setNewer(undefined);
							}}
							onTake={() => {
								setSeen(newer);
								setTitle(newer.title);
								setParts(partsOf(newer));
								setNewer(undefined);
							}}
						>
							<Newer kind={kind} newer={newer} />
						</ChangedMeanwhile>
					)}
					<Line
						autoFocus
						data={{ "data-secrets-title-field": "" }}
						hint={t("titleHint")}
						label={t("title")}
						max={TITLE_MAX}
						onChange={setTitle}
						value={title}
					/>
					{kind === "note" ? null : (
						<>
							{line("website", t("website"))}
							{line("username", t("username"))}
							<PasswordField
								keeps={kept !== undefined}
								onChange={put("password")}
								onEnter={() => void save()}
								shared={agents !== null}
								value={password}
							/>
							{agents === null ? null : <AgentsLine agents={agents} />}
						</>
					)}
					<Field.Root>
						<Field.Label>{t(kind === "note" ? "noteText" : "noteOptional")}</Field.Label>
						<TextArea
							{...QUIET}
							data-secrets-note-field=""
							maxLength={NOTE_MAX}
							onValueChange={put("note")}
							rows={kind === "note" ? 10 : 3}
							value={note}
						/>
					</Field.Root>
					<ErrorLine text={action.error} />
					<div className={styles.ends}>
						<Button disabled={action.pending} hierarchy="tertiary" onClick={onCancel}>
							{t("cancel")}
						</Button>
						<Button data-secrets-save="" disabled={!ready} pending={action.pending} type="submit">
							{t(gone ? "saveNew" : "save")}
						</Button>
					</div>
				</Stack>
			</Form>
		</Cover>
	);
}

const partsOf = ({ website, username, note }: FormStart): Parts => ({ website, username, password: "", note });

/** Who gets a new password with this form. */
function AgentsLine({ agents }: { readonly agents: NonNullable<ItemRow["agents"]> }) {
	const { t } = useMessages(messages);
	return (
		<div data-secrets-form-agents="">
			<Text>{t("formAgents", agents.name)}</Text>
			<UsedBy of={agents} />
		</div>
	);
}

/** What was saved elsewhere, to read beside what is in the form. */
function Newer({ kind, newer }: { readonly kind: ItemRow["kind"]; readonly newer: FormStart }) {
	const { t } = useMessages(messages);
	const { title, website, username, note, agents } = newer;
	const texts = [
		[t("title"), title],
		...(kind === "note"
			? []
			: [
					[t("website"), website],
					[t("username"), username],
				]),
		[t(kind === "note" ? "noteText" : "noteOptional"), note],
	].filter(([, text]) => text !== "");
	return (
		<>
			{texts.map(([label, text]) => (
				<div key={label}>
					<span className={styles.muted}>{label}</span>
					<pre className={`${styles.shown} ${styles.prose}`}>{text}</pre>
				</div>
			))}
			{kind === "note" ? null : <Text className={styles.muted}>{t("changedPassword")}</Text>}
			{agents === null ? null : <AgentsLine agents={agents} />}
		</>
	);
}

function Line({
	label,
	hint,
	value,
	max,
	onChange,
	autoFocus = false,
	data,
}: {
	readonly label: string;
	readonly hint: ReactNode;
	readonly value: string;
	readonly max: number;
	readonly onChange: (value: string) => void;
	readonly autoFocus?: boolean;
	readonly data: Readonly<Record<string, string>>;
}) {
	return (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			<Input
				{...QUIET}
				{...data}
				// the first field of a form the person just opened.
				autoFocus={autoFocus}
				maxLength={max}
				onValueChange={(next: string) => onChange(next)}
				value={value}
			/>
			{hint === undefined ? null : <Field.Description>{hint}</Field.Description>}
		</Field.Root>
	);
}
