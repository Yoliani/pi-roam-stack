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
import styles from "./secrets.module.css";
import { ShownValue } from "./shown-value.tsx";

export function ItemPage({
	held,
	row,
	onBack,
}: {
	readonly held: HeldItems;
	readonly row: ItemRow;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const [asks, setAsks] = useState<"change" | "remove">();
	const done = () => setAsks(undefined);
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
				<ChangeItem held={held} onCancel={done} onDone={done} row={row} />
			) : (
				<Values held={held} key={row.savedAt} row={row}>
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

/** What is kept of it, and `children` under it once that is known: nothing moves under a press. A login's website and user name show at once, as they say which login this is. */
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
	useEffect(() => {
		void overlap((ctx) => plain.open({ key: row.key }, ctx)).then((read) => {
			if (read.kind === "done") setOpened(read.value);
		});
	}, [overlap, plain, row.key]);
	if (opened === undefined)
		return error === undefined ? (
			<div className={row.kind === "login" ? styles.loginLoading : styles.noteLoading} />
		) : (
			<>
				<ErrorLine text={error} />
				{children}
			</>
		);
	const part = (name: Part, label: string, start?: string) => (
		<ShownValue
			held={held}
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
				<LoginAgents held={held} password={opened.password} row={row} />
			) : (
				<span className={styles.muted}>{t("notePrivate")}</span>
			)}
			{children}
		</>
	);
}
