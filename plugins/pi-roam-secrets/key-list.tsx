// The owner's secrets, in one sheet: the list, a key's page and the form for a new one, each in the other's place. The
// list has a key's name, what it is for and where it may be used; everything done to one is on its page.

import { Button, EmptyState } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ChoiceRow,
	ErrorLine,
	type Held,
	RowList,
	SearchField,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { AddKey } from "./add-key.tsx";
import { KeyPage } from "./key-page.tsx";
import { messages } from "./messages.ts";
import { type KeyRow, OwnKeys } from "./own.ts";
import { usePlaces, useScopeWords } from "./places.tsx";
import styles from "./secrets.module.css";

const READ = ["keys"] as const;

/** The owner's object as this plugin's page uses it. */
export type HeldKeys = Held<typeof OwnKeys, typeof READ>;

/** From how many keys on the list has a search. */
const SEARCHED = 8;

/** What the sheet shows. */
type Shown = { readonly kind: "list" } | { readonly kind: "add" } | { readonly kind: "key"; readonly key: string };

const LIST: Shown = { kind: "list" };

export function SecretsSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const hold = useHeld(OwnKeys, {}, READ);
	if (hold.kind === "ready") return <Secrets held={hold.held} onClose={onClose} />;
	return (
		<SheetFrame onClose={onClose} title={t("secrets")}>
			{hold.kind === "loading" ? (
				<p className={styles.muted}>{t("loading")}</p>
			) : (
				<ErrorLine text={hold.kind === "failed" ? hold.error : t("askOwner")} />
			)}
		</SheetFrame>
	);
}

function Secrets({ held, onClose }: { readonly held: HeldKeys; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState<Shown>(LIST);
	/** The key whose page was left last: the focus goes back to its row. */
	const [left, setLeft] = useState<string>();
	const open = (key: string) => setShown({ kind: "key", key });
	// A key deleted elsewhere takes its page with it.
	const row = shown.kind === "key" ? held.data.keys.rows.find(({ key }) => key === shown.key) : undefined;
	const back = () => {
		setLeft(row?.key);
		setShown(LIST);
	};
	return (
		<SheetFrame onClose={onClose} title={row?.name ?? t(shown.kind === "add" ? "add" : "secrets")}>
			{shown.kind === "add" ? (
				<AddKey held={held} onCancel={back} onDone={open} />
			) : row !== undefined ? (
				<KeyPage held={held} key={row.key} onBack={back} row={row} />
			) : (
				<List held={held} left={left} onAdd={() => setShown({ kind: "add" })} onOpen={open} />
			)}
		</SheetFrame>
	);
}

function List({
	held,
	left,
	onAdd,
	onOpen,
}: {
	readonly held: HeldKeys;
	readonly left: string | undefined;
	readonly onAdd: () => void;
	readonly onOpen: (key: string) => void;
}) {
	const { t } = useMessages(messages);
	const { rows, moreAfter } = held.data.keys;
	const { places } = usePlaces();
	const words = useScopeWords(places);
	const more = useAction(held);
	const [asked, setAsked] = useState("");
	const wanted = asked.trim().toLowerCase();
	const matches = (row: KeyRow) => `${row.name} ${row.about} ${words(row.scope)}`.toLowerCase().includes(wanted);
	const found = rows.filter(matches);
	const add = (
		<Button data-secrets-add="" iconStart={<AddIcon />} onClick={onAdd}>
			{t("add")}
		</Button>
	);
	if (rows.length === 0)
		return (
			<EmptyState.Root data-secrets-none="">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("none")}</EmptyState.Title>
						<EmptyState.Description>
							{t("note")} {t("noneMore")}
						</EmptyState.Description>
					</EmptyState.Copy>
					<div>{add}</div>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	return (
		<div
			className={styles.where}
			ref={(list) => {
				if (left === undefined) return;
				list?.querySelector<HTMLElement>(`[data-secrets-key="${left}"]`)?.focus();
			}}
		>
			<div className={styles.head}>
				<span className={styles.muted}>{t("note")}</span>
				{add}
			</div>
			{rows.length < SEARCHED ? null : (
				<SearchField clearLabel={t("clearFind")} onChange={setAsked} placeholder={t("find")} value={asked} />
			)}
			{found.length === 0 ? (
				<output className={styles.muted}>{t("noneFound")}</output>
			) : (
				<RowList data={{ "data-secrets-list": "" }}>
					{found.map((row) => (
						<ChoiceRow
							data={{ "data-secrets-key": row.key, "data-secrets-name": row.name }}
							description={row.about === "" ? undefined : row.about}
							end={words(row.scope)}
							Icon={undefined}
							key={row.key}
							name={<span className={styles.name}>{row.name}</span>}
							onChoose={() => onOpen(row.key)}
						/>
					))}
				</RowList>
			)}
			{moreAfter ? (
				<Button
					hierarchy="tertiary"
					onClick={() => void more.run((ctx) => held.plain.more(ctx))}
					pending={more.pending}
				>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={more.error} />
		</div>
	);
}
