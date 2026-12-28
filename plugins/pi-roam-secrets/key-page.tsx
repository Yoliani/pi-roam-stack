// One key: its value, what it is for, where it may be used, and at the end what replaces or deletes it. As in all of Pi's
// settings a choice applies at once; only a text and a new value have a Save.

import { Button, Field, Form, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ArrowBackIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	RefreshIcon,
	RowList,
	TextRow,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { ChangedMeanwhile } from "./changed.tsx";
import type { HeldKeys } from "./key-list.tsx";
import { Machines, useMachineList } from "./machines.tsx";
import { messages } from "./messages.ts";
import type { KeyRow, WholeKey } from "./own.ts";
import { usePlaces, usePlacesKnown, useSlow, Where } from "./places.tsx";
import { Plugins, usePlugins } from "./plugin-uses.tsx";
import { ABOUT_MAX } from "./rules.ts";
import styles from "./secrets.module.css";
import { ShownValue } from "./shown-value.tsx";
import { UsedBy } from "./uses.tsx";
import { savable, ValueField } from "./value-field.tsx";

/** What the page asks for now. */
type Asks = "about" | "value" | "remove";

export function KeyPage({
	held,
	row,
	gone,
	onBack,
}: {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	/** It was deleted elsewhere: `row` is the last there was. */
	readonly gone: boolean;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const [asks, setAsks] = useState<Asks>();
	const done = () => setAsks(undefined);
	const typing = asks === "about" || asks === "value";
	const plugins = usePlugins(held, row);
	const machines = useMachineList();
	const placesKnown = usePlacesKnown();
	// The page is put together from several answers. What gives more touches all of them: the places, the machines and the
	// plugins. So it waits until each is there, and the plugins are of the row's own count, the one that is sent. What
	// only takes back waits for nothing.
	const mayWiden = !gone && plugins.read?.rev === row.rev && machines.kind !== "loading" && placesKnown;
	const loading = plugins.read === undefined && plugins.error === undefined;
	const slow = useSlow(loading);
	useEffect(() => {
		// Only a form stays, with what was typed in it.
		if (gone && !typing) onBack();
	}, [gone, typing, onBack]);
	// A form takes the page's place: what it says is all it is about, and nothing beside it changes the key meanwhile.
	if (typing) {
		const Asked = asks === "about" ? AboutForm : ReplaceForm;
		return (
			<Stack align="stretch" data-secrets-page={row.name} gap="medium">
				{gone ? (
					<strong data-secrets-gone="" role="alert">
						{t("goneKey")}
					</strong>
				) : null}
				<Asked gone={gone} held={held} onDone={done} row={row} />
			</Stack>
		);
	}
	return (
		<Stack align="stretch" className={styles.keyPage} data-secrets-page={row.name} gap="medium">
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
			<RowList>
				<TextRow
					data={{ "data-secrets-about": "" }}
					empty={t("noAbout")}
					onChoose={() => setAsks("about")}
					text={row.about}
				/>
				<ShownValue
					held={held}
					key={row.savedAt}
					label={t("value")}
					read={async (ctx) => (await held.plain.read({ key: row.key }, ctx)).value}
				/>
			</RowList>
			<Where
				label={t("where")}
				name={row.name}
				mayWiden={mayWiden}
				onSave={(scope, after, ctx) => held.plain.change({ key: row.key, rev: after ?? row.rev, scope }, ctx)}
				scope={row.scope}
			/>
			<Machines
				list={machines}
				machines={row.machines}
				mayWiden={mayWiden}
				note={t("machinesNote")}
				onAllow={(machine, on, ctx) =>
					on
						? held.plain.extend({ key: row.key, rev: row.rev, machine }, ctx)
						: held.plain.dropMachine({ key: row.key, machine }, ctx)
				}
			/>
			<Plugins held={held} list={plugins} mayWiden={mayWiden} row={row} />
			{loading && !slow ? null : (
				// Below what has no height yet: with it, so that nothing moves under a press.
				<>
					<RowList>
						<ActionRow
							data={{ "data-secrets-replace": "" }}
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
				</>
			)}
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

type FormProps = {
	readonly held: HeldKeys;
	readonly row: KeyRow;
	readonly gone: boolean;
	readonly onDone: () => void;
};

function AboutForm({ held, row, gone, onDone }: FormProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	/** The key as the person saw it last. */
	const [seen, setSeen] = useState(row);
	const [changed, setChanged] = useState(false);
	const [about, setAbout] = useState(row.about);
	const save = async () => {
		if (gone || changed) return;
		const saved = await action.run((ctx) => held.plain.change({ key: row.key, rev: seen.rev, about }, ctx));
		if (saved.kind !== "done") return;
		if (saved.value.kind === "changed") setChanged(true);
		else onDone();
	};
	const go = () => {
		setSeen(row);
		setChanged(false);
	};
	return (
		<Form aria-label={t("about")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="medium">
				{changed && !gone ? (
					<ChangedMeanwhile
						onKeep={go}
						onTake={() => {
							setAbout(row.about);
							go();
						}}
					>
						<Text>{row.about === "" ? t("noAbout") : row.about}</Text>
					</ChangedMeanwhile>
				) : null}
				<Field.Root>
					<Field.Label>{t("about")}</Field.Label>
					<Input
						autoComplete="off"
						// the one field of a form the person just opened.
						autoFocus
						data-secrets-about-field=""
						maxLength={ABOUT_MAX}
						onValueChange={(next: string) => setAbout(next)}
						value={about}
					/>
				</Field.Root>
				<ErrorLine text={action.error} />
				<FormEnd onCancel={onDone} pending={action.pending} ready={!gone && !changed} />
			</Stack>
		</Form>
	);
}

function ReplaceForm({ held, row, gone, onDone }: FormProps) {
	const { t } = useMessages(messages);
	const { overlap, error: unread } = useAction(held);
	const action = useAction(held);
	/** Who gets the new value, as the person saw it last; and as it is now, if that was changed. */
	const [seen, setSeen] = useState<WholeKey>();
	const [newer, setNewer] = useState<WholeKey>();
	const [value, setValue] = useState("");
	const { plain } = held;
	useEffect(() => {
		void overlap((ctx) => plain.look({ key: row.key }, ctx)).then((read) => {
			if (read.kind === "done") setSeen(read.value);
		});
	}, [overlap, plain, row.key]);
	const { places, error: unplaced } = usePlaces();
	// Nothing to type in before it is said who gets it; and nothing moves under a press.
	if (seen === undefined || (places === undefined && unplaced === undefined))
		return (
			<div className={styles.noteLoading}>
				<ErrorLine text={unread} />
			</div>
		);
	const ready = savable(value) && newer === undefined && !gone;
	const save = async () => {
		if (!ready) return;
		const saved = await action.run(async (ctx) => {
			const answer = await plain.replace({ key: row.key, rev: seen.rev, value }, ctx);
			if (answer.kind === "changed") setNewer(await plain.look({ key: row.key }, ctx));
			return answer.kind === "saved";
		});
		if (saved.kind === "done" && saved.value) onDone();
	};
	return (
		<Form aria-label={t("replaceTitle")} onFormSubmit={() => void save()}>
			<Stack align="stretch" gap="medium">
				{newer === undefined || gone ? null : (
					<ChangedMeanwhile
						onKeep={() => {
							setSeen(newer);
							setNewer(undefined);
						}}
					>
						<UsedBy of={newer} />
					</ChangedMeanwhile>
				)}
				<ValueField autoFocus label={t("newValue")} onChange={setValue} onEnter={() => void save()} value={value} />
				{newer !== undefined || gone ? null : <UsedBy of={seen} />}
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
