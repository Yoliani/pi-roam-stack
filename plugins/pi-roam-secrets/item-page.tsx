// A login's or a note's page: each part with Show and Copy, a login's use by agents, and Change and Delete.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ArrowBackIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	RowList,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useState } from "react";
import { ChangeItem } from "./item-form.tsx";
import type { HeldItems } from "./key-list.tsx";
import { LoginAgents } from "./login-agents.tsx";
import { messages } from "./messages.ts";
import type { ItemRow, Opened, Part } from "./own.ts";
import { useSlow } from "./places.tsx";
import styles from "./secrets.module.css";
import { ShownValue } from "./shown-value.tsx";

export function ItemPage({
	held,
	row,
	gone,
	onBack,
	onOpen,
}: {
	readonly held: HeldItems;
	readonly row: ItemRow;
	/** It was deleted elsewhere: `row` is the last there was. */
	readonly gone: boolean;
	readonly onBack: () => void;
	readonly onOpen: (key: string) => void;
}) {
	const { t } = useMessages(messages);
	const [asks, setAsks] = useState<"change" | "remove">();
	const done = () => setAsks(undefined);
	const typing = asks === "change";
	useEffect(() => {
		// Only a form stays, with what was typed in it.
		if (gone && !typing) onBack();
	}, [gone, typing, onBack]);
	return (
		<Stack align="stretch" data-secrets-page={row.title} gap="medium">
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
			{asks === "change" ? (
				<ChangeItem
					gone={gone}
					held={held}
					id={row.key}
					kind={row.kind}
					onCancel={done}
					onDone={(key) => (key === row.key ? done() : onOpen(key))}
				/>
			) : (
				<Values held={held} row={row}>
					<RowList>
						<ActionRow
							data={{ "data-secrets-change": "" }}
							Icon={EditIcon}
							label={t("changeAct")}
							onChoose={() => setAsks("change")}
						/>
						<ActionRow
							danger
							data={{ "data-secrets-remove": "" }}
							Icon={DeleteIcon}
							label={t(row.kind === "login" ? "removeLogin" : "removeNote")}
							onChoose={() => setAsks("remove")}
						/>
					</RowList>
					<span className={styles.muted} data-secrets-times="">
						{row.usedAt === 0 ? t("itemSaved", row.savedAt) : t("itemUsed", row.savedAt, row.usedAt)}
					</span>
				</Values>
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
					text={t(row.kind === "login" ? "removeLoginText" : "removeNoteText")}
					title={t("removeTitle", row.title)}
				/>
			) : null}
		</Stack>
	);
}

/**
 * What is kept of it, and `children` under it once that is known: nothing moves under a press. A login's website and
 * user name show at once, as they say which login this is.
 */
function Values({
	held,
	row,
	children,
}: {
	readonly held: HeldItems;
	readonly row: ItemRow;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(held);
	const [opened, setOpened] = useState<Opened>();
	const { plain } = held;
	// Read again once its text was changed elsewhere; until that is here, what shows is the older one (`current` below).
	// biome-ignore lint/correctness/useExhaustiveDependencies: `savedAt` says that the text changed.
	useEffect(() => {
		void overlap((ctx) => plain.open({ key: row.key }, ctx)).then((read) => {
			// The answers may come in another order than they were asked for.
			if (read.kind === "done")
				setOpened((before) => (before !== undefined && before.savedAt > read.value.savedAt ? before : read.value));
		});
	}, [overlap, plain, row.key, row.savedAt]);
	const loading = opened === undefined && error === undefined;
	const slow = useSlow(loading);
	if (opened === undefined)
		return loading && !slow ? (
			<div className={row.kind === "login" ? styles.loginLoading : styles.noteLoading} />
		) : (
			<>
				<ErrorLine text={error} />
				{/* What can be taken back is there without its text; nothing is allowed without it. */}
				{row.kind === "login" ? <LoginAgents current={false} held={held} password={undefined} row={row} /> : null}
				{children}
			</>
		);
	const part = (name: Part, label: string, start?: string) => (
		<ShownValue
			held={held}
			key={`${name} ${opened.savedAt}`}
			label={label}
			link={name === "website"}
			part={name}
			prose={name === "note"}
			read={async (ctx) => (await held.plain.read({ key: row.key, part: name }, ctx)).value}
			start={start}
		/>
	);
	return (
		<>
			<RowList>
				{opened.website === "" ? null : part("website", t("website"), opened.website)}
				{opened.username === "" ? null : part("username", t("username"), opened.username)}
				{opened.password === "none" ? null : part("password", t("password"))}
				{opened.note ? part("note", t(row.kind === "note" ? "noteText" : "noteOptional")) : null}
			</RowList>
			{row.kind === "login" ? (
				<LoginAgents
					held={held}
					password={opened.password}
					// What the person decides on is this login as it shows here: with an older text nothing is allowed.
					current={opened.savedAt === row.savedAt}
					row={row}
				/>
			) : (
				<span className={styles.muted}>{t("notePrivate")}</span>
			)}
			{children}
		</>
	);
}
