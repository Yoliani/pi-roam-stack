// The owner's vault, in one sheet: the list of keys, logins and notes, the page of one, and the forms for a new one, each
// in the other's place. The list has what is in the clear: a name or title, what a key is for, and where agents may use
// it; everything done to one is on its page.

import { Button, EmptyState, SegmentedControl } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ArrowBackIcon,
	ChoiceRow,
	DescriptionIcon,
	ErrorLine,
	type Held,
	KeyIcon,
	PersonIcon,
	RowList,
	SearchField,
	SheetFrame,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { AddKey } from "./add-key.tsx";
import { AddItem } from "./item-form.tsx";
import { ItemPage } from "./item-page.tsx";
import { KeyPage } from "./key-page.tsx";
import { useMachineList } from "./machines.tsx";
import { messages } from "./messages.ts";
import { type ItemRow, type KeyRow, OwnItems, OwnKeys, type Scope } from "./own.ts";
import { usePlaces, useScopeWords } from "./places.tsx";
import styles from "./secrets.module.css";

const KEYS = ["keys"] as const;
const ITEMS = ["items"] as const;

/** The owner's objects as this plugin's page uses them. */
export type HeldKeys = Held<typeof OwnKeys, typeof KEYS>;
export type HeldItems = Held<typeof OwnItems, typeof ITEMS>;

type Kind = "key" | ItemRow["kind"];

const KINDS: readonly {
	readonly kind: Kind;
	readonly Icon: ComponentType;
	readonly many: "keys" | "logins" | "notes";
	readonly add: "add" | "addLogin" | "addNote";
	readonly about: "keyAbout" | "loginAbout" | "noteAbout";
}[] = [
	{ kind: "key", Icon: KeyIcon, many: "keys", add: "add", about: "keyAbout" },
	{ kind: "login", Icon: PersonIcon, many: "logins", add: "addLogin", about: "loginAbout" },
	{ kind: "note", Icon: DescriptionIcon, many: "notes", add: "addNote", about: "noteAbout" },
];
const kindOf = (kind: Kind) => KINDS.find((each) => each.kind === kind)!;

/** What the sheet shows; `add` without a kind asks for it. */
type Shown =
	| { readonly kind: "list" }
	| { readonly kind: "add"; readonly what: Kind | undefined }
	| { readonly kind: "one"; readonly key: string };

const LIST: Shown = { kind: "list" };

/** What the person looks for: it stays while they are on a page and come back. */
type Wanted = { readonly text: string; readonly kind: Kind | "all" };

export function SecretsSheet({ onClose }: { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const keys = useHeld(OwnKeys, {}, KEYS);
	const items = useHeld(OwnItems, {}, ITEMS);
	if (keys.kind === "ready" && items.kind === "ready")
		return <Secrets items={items.held} keys={keys.held} onClose={onClose} />;
	const failed = [keys, items].find(({ kind }) => kind === "failed" || kind === "unavailable");
	return (
		<SheetFrame onClose={onClose} title={t("secrets")}>
			{failed === undefined ? (
				<p className={styles.muted}>{t("loading")}</p>
			) : (
				<ErrorLine text={failed.kind === "failed" ? failed.error : t("askOwner")} />
			)}
		</SheetFrame>
	);
}

type Holds = { readonly keys: HeldKeys; readonly items: HeldItems };

function Secrets({ keys, items, onClose }: Holds & { readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState<Shown>(LIST);
	// Asked for here, so that a page has the machines as it opens.
	useMachineList();
	const [wanted, setWanted] = useState<Wanted>({ text: "", kind: "all" });
	/** The one whose page was left last: the focus goes back to its row. */
	const [left, setLeft] = useState<string>();
	const open = (key: string) => setShown({ kind: "one", key });
	const at = shown.kind === "one" ? shown.key : undefined;
	const key = keys.data.keys.rows.find((row) => row.key === at);
	const item = items.data.items.rows.find((row) => row.key === at);
	const back = useCallback(() => {
		setLeft(at);
		setShown(LIST);
	}, [at]);
	// One deleted elsewhere is still there for its page, which goes, or stays for what is being typed in it.
	const last = useRef<{ readonly key?: KeyRow | undefined; readonly item?: ItemRow | undefined }>({});
	useEffect(() => {
		if (at === undefined || key !== undefined || item !== undefined) last.current = { key, item };
	}, [at, key, item]);
	const [keyShown, itemShown] = [key ?? last.current.key, item ?? last.current.item];
	const adds = shown.kind === "add" ? shown.what : undefined;
	const title =
		(shown.kind === "one" ? (keyShown?.name ?? itemShown?.title) : undefined) ??
		t(shown.kind !== "add" ? "secrets" : adds === undefined ? "addAny" : kindOf(adds).add);
	return (
		<SheetFrame onClose={onClose} title={title}>
			{shown.kind === "add" ? (
				adds === "key" ? (
					<AddKey held={keys} onCancel={back} onDone={open} />
				) : adds === undefined ? (
					<WhichKind onBack={back} onChoose={(what) => setShown({ kind: "add", what })} />
				) : (
					<AddItem held={items} kind={adds} onCancel={back} onDone={open} />
				)
			) : at !== undefined && keyShown?.key === at ? (
				<KeyPage gone={key === undefined} held={keys} key={at} onBack={back} row={keyShown} />
			) : at !== undefined && itemShown?.key === at ? (
				<ItemPage gone={item === undefined} held={items} key={at} onBack={back} onOpen={open} row={itemShown} />
			) : (
				<List
					items={items.data.items.rows}
					keys={keys.data.keys.rows}
					left={left}
					onAdd={() => setShown({ kind: "add", what: wanted.kind === "all" ? undefined : wanted.kind })}
					onOpen={open}
					onWant={setWanted}
					wanted={wanted}
				/>
			)}
		</SheetFrame>
	);
}

function WhichKind({ onBack, onChoose }: { readonly onBack: () => void; readonly onChoose: (kind: Kind) => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.where}>
			<Button
				autoFocus
				className={styles.back}
				density="compact"
				hierarchy="tertiary"
				iconStart={<ArrowBackIcon />}
				onClick={onBack}
			>
				{t("back")}
			</Button>
			<RowList>
				{KINDS.map(({ kind, Icon, add, about }) => (
					<ChoiceRow
						data={{ "data-secrets-add-kind": kind }}
						description={t(about)}
						end={undefined}
						Icon={Icon}
						key={kind}
						name={t(add)}
						onChoose={() => onChoose(kind)}
					/>
				))}
			</RowList>
		</div>
	);
}

/** A row of the list, of whichever kind. */
type Row = {
	readonly key: string;
	readonly kind: Kind;
	readonly name: string;
	readonly about: string;
	/** Where agents may use it; `null`: nowhere, it is private. */
	readonly scope: Scope | null;
};

const rowsOf = (keys: readonly KeyRow[], items: readonly ItemRow[]): readonly Row[] =>
	[
		...keys.map(({ key, name, about, scope }): Row => ({ key, kind: "key", name, about, scope })),
		...items.map(
			({ key, kind, title, agents }): Row => ({
				key,
				kind,
				name: title,
				about: agents?.name ?? "",
				scope: agents?.scope ?? null,
			}),
		),
	].toSorted((a, b) => a.name.localeCompare(b.name));

function List({
	keys,
	items,
	left,
	wanted,
	onWant,
	onAdd,
	onOpen,
}: {
	readonly keys: readonly KeyRow[];
	readonly items: readonly ItemRow[];
	readonly left: string | undefined;
	readonly wanted: Wanted;
	readonly onWant: (wanted: Wanted) => void;
	readonly onAdd: () => void;
	readonly onOpen: (key: string) => void;
}) {
	const { t } = useMessages(messages);
	const { places } = usePlaces();
	const scopeWords = useScopeWords(places);
	const words = ({ scope }: Row) => (scope === null ? t("private") : scopeWords(scope));
	const rows = rowsOf(keys, items);
	const text = wanted.text.trim().toLowerCase();
	const found = rows.filter(
		(row) =>
			(wanted.kind === "all" || row.kind === wanted.kind) &&
			`${row.name} ${row.about} ${words(row)}`.toLowerCase().includes(text),
	);
	const add = (
		<Button data-secrets-add="" iconStart={<AddIcon />} onClick={onAdd}>
			{t("addAny")}
		</Button>
	);
	if (rows.length === 0)
		return (
			<EmptyState.Root data-secrets-none="">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("none")}</EmptyState.Title>
						<EmptyState.Description>{t("noneMore")}</EmptyState.Description>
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
			<SearchField
				autoFocus={false}
				clearLabel={t("clearFind")}
				data={{ "data-secrets-find": "" }}
				onChange={(next) => onWant({ ...wanted, text: next })}
				placeholder={t("find")}
				value={wanted.text}
			/>
			<SegmentedControl.Root<Wanted["kind"]>
				aria-label={t("kinds")}
				className={styles.choice}
				data-secrets-kinds=""
				density="compact"
				onValueChange={([next]) => onWant({ ...wanted, kind: next ?? "all" })}
				value={[wanted.kind]}
			>
				<SegmentedControl.Item value="all">{t("all")}</SegmentedControl.Item>
				{KINDS.map(({ kind, many }) => (
					<SegmentedControl.Item key={kind} value={kind}>
						{t(many)}
					</SegmentedControl.Item>
				))}
			</SegmentedControl.Root>
			{found.length === 0 ? (
				<output className={styles.muted}>{t("noneFound")}</output>
			) : (
				<RowList data={{ "data-secrets-list": "" }}>
					{found.map((row) => (
						<ChoiceRow
							data={{
								"data-secrets-key": row.key,
								"data-secrets-name": row.name,
								"data-secrets-kind": row.kind,
							}}
							description={row.about === "" ? undefined : row.about}
							end={words(row)}
							Icon={kindOf(row.kind).Icon}
							key={row.key}
							name={<span className={row.kind === "key" ? styles.name : styles.title}>{row.name}</span>}
							onChoose={() => onOpen(row.key)}
						/>
					))}
				</RowList>
			)}
		</div>
	);
}
