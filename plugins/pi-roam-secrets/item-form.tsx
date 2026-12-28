// The form of a login or a note, for a new one and to change one. It starts with what is kept, but for the password:
// that one isn't loaded, and an empty field keeps it.

import { Button, Field, Form, Input, Stack, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { Cover } from "./cover.tsx";
import type { HeldItems } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { ItemRow, Parts } from "./own.ts";
import { PasswordField } from "./password-field.tsx";
import { hiddenAs, LINE_MAX, NOTE_MAX, plainLine, TITLE_MAX, titled } from "./rules.ts";
import styles from "./secrets.module.css";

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
	return <ItemForm {...props} kind={kind} row={undefined} start={EMPTY} />;
}

export function ChangeItem({ row, ...props }: Props & { readonly row: ItemRow }) {
	const { held } = props;
	const { overlap, error } = useAction(held);
	const [start, setStart] = useState<Parts>();
	const { plain } = held;
	useEffect(() => {
		void overlap((ctx) => plain.form({ key: row.key }, ctx)).then((read) => {
			if (read.kind === "done") setStart({ ...read.value, password: "" });
		});
	}, [overlap, plain, row.key]);
	if (start === undefined) return <ErrorLine text={error} />;
	return <ItemForm {...props} kind={row.kind} row={row} start={start} />;
}

function ItemForm({
	held,
	kind,
	row: now,
	start,
	onDone,
	onCancel,
}: Props & { readonly kind: ItemRow["kind"]; readonly row: ItemRow | undefined; readonly start: Parts }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	// As it was when the form opened: what is saved elsewhere meanwhile isn't overwritten, and
	// agents allowed meanwhile get nothing.
	const [row] = useState(now);
	const [title, setTitle] = useState(row?.title ?? "");
	const [parts, setParts] = useState(start);
	const put = (part: keyof Parts) => (value: string) => setParts((before) => ({ ...before, [part]: value }));
	const { website, username, password, note } = parts;
	const shared = now?.agents != null;
	const something = kind === "note" ? note.trim() !== "" : row !== undefined || Object.values(parts).some(Boolean);
	const ready =
		titled(title) !== "" &&
		something &&
		plainLine(website) &&
		plainLine(username) &&
		(!shared || password === "" || hiddenAs(password) === "ok");
	const save = async () => {
		if (!ready) return;
		const saved = await action.run(async (ctx) => {
			if (row === undefined) return (await held.plain.add({ kind, title, ...parts }, ctx)).key;
			const { password: next, ...rest } = parts;
			const change = { key: row.key, seen: row.savedAt, agents: row.agents, title, ...rest };
			await held.plain.change({ ...change, ...(next === "" ? {} : { password: next }) }, ctx);
			return row.key;
		});
		if (saved.kind === "done") onDone(saved.value);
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
				aria-label={t(row !== undefined ? "change" : kind === "login" ? "addLogin" : "addNote")}
				onFormSubmit={() => void save()}
			>
				<Stack align="stretch" gap="medium">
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
								keeps={row !== undefined}
								onChange={put("password")}
								onEnter={() => void save()}
								shared={shared}
								value={password}
							/>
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
							{t("save")}
						</Button>
					</div>
				</Stack>
			</Form>
		</Cover>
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
