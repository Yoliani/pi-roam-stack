// One key: its value, what it is for, where it may be used, and at the end what replaces or deletes it. As in all of Pi's
// settings a choice applies at once; only a text and a new value have a Save.

import { Button, Form, Input, Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ArrowBackIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	RefreshIcon,
	RowList,
	SwitchRow,
	TextRow,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { HeldKeys } from "./key-list.tsx";
import { messages } from "./messages.ts";
import type { KeyRow } from "./own.ts";
import { WhereField } from "./places.tsx";
import { ABOUT_MAX } from "./rules.ts";
import styles from "./secrets.module.css";
import { ShownValue } from "./shown-value.tsx";
import { ValueField } from "./value-field.tsx";

/** What the page asks for now. */
type Asks = "about" | "value" | "remove";

export function KeyPage({
	held,
	row,
	onBack,
}: {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const [asks, setAsks] = useState<Asks>();
	const done = () => setAsks(undefined);
	return (
		<Stack align="stretch" data-secrets-page={row.name} gap="medium">
			<Button
				// the row pressed is gone, so the focus moves to the page's start.
				autoFocus
				className={styles.back}
				data-secrets-back=""
				density="compact"
				hierarchy="tertiary"
				iconStart={<ArrowBackIcon />}
				onClick={onBack}
			>
				{t("back")}
			</Button>
			<div>
				{asks === "about" ? <AboutForm held={held} onDone={done} row={row} /> : null}
				<RowList>
					{asks === "about" ? null : (
						<TextRow
							data={{ "data-secrets-about": "" }}
							empty={t("noAbout")}
							onChoose={() => setAsks("about")}
							text={row.about}
						/>
					)}
					{asks === "value" ? null : <ShownValue held={held} key={row.savedAt} row={row} />}
				</RowList>
				{asks === "value" ? <ReplaceForm held={held} onDone={done} row={row} /> : null}
			</div>
			<div className={styles.where}>
				<h3 className={styles.label}>{t("where")}</h3>
				<Where held={held} row={row} />
			</div>
			<RowList>
				<ActionRow
					data={{ "data-secrets-replace": "" }}
					disabled={asks === "value"}
					Icon={RefreshIcon}
					label={t("replace")}
					onChoose={() => setAsks("value")}
				/>
				<ActionRow
					danger
					data={{ "data-secrets-remove": "" }}
					Icon={DeleteIcon}
					label={t("remove")}
					onChoose={() => setAsks("remove")}
				/>
			</RowList>
			<span className={styles.muted} data-secrets-times="">
				{row.usedAt === 0 ? t("savedNever", row.savedAt) : t("savedUsed", row.savedAt, row.usedAt)}
			</span>
			{asks === "remove" ? (
				<ConfirmSheet
					act={t("removeAct")}
					data={{ "data-secrets-remove-ask": "" }}
					onClose={done}
					onConfirm={async (ctx) => {
						await held.plain.remove({ key: row.key }, ctx);
						onBack();
					}}
					text={t("removeText")}
					title={t("removeTitle", row.name)}
				/>
			) : null}
		</Stack>
	);
}

type FormProps = { readonly held: HeldKeys; readonly row: KeyRow; readonly onDone: () => void };

function AboutForm({ held, row, onDone }: FormProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [about, setAbout] = useState(row.about);
	const save = async () => {
		const saved = await action.run((ctx) => held.plain.change({ key: row.key, about }, ctx));
		if (saved.kind === "done") onDone();
	};
	return (
		<Form aria-label={t("about")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				<Input
					aria-label={t("about")}
					autoComplete="off"
					// the one field of a form the person just opened.
					autoFocus
					data-secrets-about-field=""
					maxLength={ABOUT_MAX}
					onValueChange={(next: string) => setAbout(next)}
					value={about}
				/>
				<ErrorLine text={action.error} />
				<FormEnd onCancel={onDone} pending={action.pending} ready />
			</Stack>
		</Form>
	);
}

function ReplaceForm({ held, row, onDone }: FormProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [value, setValue] = useState("");
	const ready = value.trim() !== "";
	const save = async () => {
		if (!ready) return;
		const saved = await action.run((ctx) => held.plain.replace({ key: row.key, value }, ctx));
		if (saved.kind === "done") onDone();
	};
	return (
		<Form aria-label={t("replaceTitle")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="small">
				<ValueField autoFocus label={t("newValue")} onChange={setValue} onEnter={() => void save()} value={value} />
				<ErrorLine text={action.error} />
				<FormEnd onCancel={onDone} pending={action.pending} ready={ready} />
			</Stack>
		</Form>
	);
}

function FormEnd({
	onCancel,
	pending,
	ready,
}: {
	readonly onCancel: () => void;
	readonly pending: boolean;
	readonly ready: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.ends}>
			<Button disabled={pending} hierarchy="tertiary" onClick={onCancel}>
				{t("cancel")}
			</Button>
			<Button data-secrets-save="" disabled={!ready} pending={pending} type="submit">
				{t("save")}
			</Button>
		</div>
	);
}

/** Where the key may be used, each choice saved as it is made. */
function Where({ held, row }: { readonly held: HeldKeys; readonly row: KeyRow }) {
	const { t } = useMessages(messages);
	const where = useAction(held);
	const machines = useAction(held);
	/** The last project was unticked, which leaves the key nowhere, or the choice is taken by another key. */
	const [open, setOpen] = useState<"last" | "taken">();
	return (
		<Stack align="stretch" gap="small">
			<WhereField
				onChange={async (scope) => {
					if (scope === undefined) return setOpen(row.scope.kind === "places" ? "last" : undefined);
					setOpen(undefined);
					const saved = await where.overlap((ctx) => held.plain.change({ key: row.key, scope }, ctx));
					if (saved.kind === "done" && saved.value.kind === "taken") setOpen("taken");
				}}
				scope={row.scope}
			/>
			{open === "last" ? <output className={styles.muted}>{t("choosePlace")}</output> : null}
			<ErrorLine text={open === "taken" ? t("taken", row.name) : where.error} />
			<RowList>
				<SwitchRow
					checked={row.elsewhere}
					data={{ "data-secrets-elsewhere": "" }}
					description={t("elsewhereHint")}
					disabled={machines.pending}
					label={t("elsewhere")}
					onChange={(elsewhere) => void machines.run((ctx) => held.plain.change({ key: row.key, elsewhere }, ctx))}
				/>
			</RowList>
			<ErrorLine text={machines.error} />
		</Stack>
	);
}
