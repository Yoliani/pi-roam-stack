// The row in the message box, above the text: what is attached, in the order of the text. The draft is Pi's; this row only reads it, and
// Remove takes the file's chip out of it, which also ends an upload under way.

import { announce, Composer } from "@earendil-works/elanor-react";
import { CloseSmallIcon, createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { CardFace, useAbout, useMachineSource, useOnScreen, useShown } from "./card.tsx";
import styles from "./file-previews.module.css";
import { lookOf } from "./kinds.ts";
import { messages } from "./messages.ts";
import { useOpen } from "./open.tsx";
import { type Attached, type Own, type Upload, useOwn, useUploads } from "./own.ts";
import { useBox } from "./place.ts";
import { useWanted } from "./preference.tsx";
import { fileOf, isPreviewed, nameOf } from "./subject.ts";

/** A file's chip in the draft: a mention, or a file still on its way, which Pi keeps as a chip of kind `upload`. */
type Chip = {
	readonly kind: string;
	readonly id: string;
	readonly label: string;
	readonly type?: string;
	readonly subject?: unknown;
};

function attachedIn(value: readonly (string | Chip)[]): readonly Attached[] {
	const found: Attached[] = [];
	for (const each of value) {
		if (typeof each === "string") continue;
		const { kind, id, label, type, subject } = each;
		if (kind === "upload") found.push({ chip: id, label, file: undefined });
		else if (kind === "mention" && type !== undefined) {
			const file = fileOf({ type, subject, label });
			if (file !== undefined) found.push({ chip: id, label, file });
		}
	}
	return found;
}

const same = (a: readonly Attached[], b: readonly Attached[]) =>
	a.length === b.length &&
	a.every(({ chip, file }, at) => chip === b[at]!.chip && (file === undefined) === (b[at]!.file === undefined));

export function AttachedRow(props: ComposerButtonProps) {
	return useWanted() ? <Row {...props} /> : null;
}

function Row({ where, focus }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const { workspace, session, conversation } = where;
	const actions = Composer.useActions<Chip>();
	const files = Composer.useValue<Chip, readonly Attached[]>(attachedIn, same);
	const owns = useOwn(session === undefined ? `new ${workspace}` : `${session}/${conversation}`, files);
	// What is only named with `@` keeps its chip alone, but for pictures and videos.
	const attached = files.filter(({ chip, file }) => file === undefined || owns.has(chip) || isPreviewed(file));
	const list = useRef<HTMLUListElement>(null);
	const start = useRef<HTMLSpanElement>(null);
	const place = useBox(start, attached.length > 0);
	const uploads = useUploads(
		place?.panel,
		attached.flatMap(({ chip, file }) => (file === undefined ? [chip] : [])),
	);
	const { open, look } = useOpen(where);
	if (attached.length === 0) return look;
	if (place === undefined)
		return (
			<>
				<span hidden ref={start} />
				{look}
			</>
		);

	const remove = ({ chip, label }: Attached, at: number) => {
		const value = actions.getValue();
		let start = 0;
		for (const [index, each] of value.entries()) {
			if (typeof each !== "string" && each.id === chip) {
				const next = value[index + 1];
				// The space that came with it goes with it.
				const end = start + (typeof next === "string" && next.startsWith(" ") ? 2 : 1);
				const from = list.current;
				const held = from?.contains(document.activeElement) === true;
				actions.insert("", { at: { start, end } });
				announce(t("removed", nameOf(label)), from ?? document.body);
				// The keyboard goes on with the file that took its place, else with the text.
				if (!held) return;
				requestAnimationFrame(() => {
					const left = list.current?.querySelectorAll<HTMLElement>("[data-file-preview-remove]");
					const next = left?.[Math.min(at, left.length - 1)];
					if (next === undefined) focus();
					else next.focus();
				});
				return;
			}
			start += typeof each === "string" ? each.length : 1;
		}
	};

	const row = (
		// biome-ignore lint/a11y/useKeyWithClickEvents: beside the cards it is the box's empty part, as around the text.
		<ul
			aria-label={t("attached")}
			className={styles.row}
			data-file-previews="box"
			onClick={(event) => {
				if (event.target === event.currentTarget) focus();
			}}
			ref={list}
		>
			{attached.map((each, at) => {
				const { chip, file } = each;
				const own = owns.get(chip);
				return (
					<Item
						attached={each}
						// One card from this browser to the machine: it isn't drawn anew as its file lands.
						key={own?.key ?? chip}
						onOpen={file === undefined || open === undefined ? undefined : (from) => open(file, from)}
						onRemove={() => remove(each, at)}
						own={own}
						upload={uploads.get(chip)}
						workspace={workspace}
					/>
				);
			})}
		</ul>
	);
	return (
		<>
			{place.place === undefined ? row : createPortal(row, place.place)}
			{look}
		</>
	);
}

function Item(props: {
	readonly attached: Attached;
	readonly own: Own | undefined;
	readonly upload: Upload | undefined;
	readonly workspace: ComposerButtonProps["where"]["workspace"];
	readonly onOpen: ((from: Element) => void) | undefined;
	readonly onRemove: () => void;
}) {
	const { attached, own, upload, workspace, onOpen, onRemove } = props;
	const { t } = useMessages(messages);
	const place = useRef<HTMLLIElement>(null);
	const on = useOnScreen(place);
	const name = nameOf(attached.label);
	// The file in this browser is shown for as long as it is here: nothing is fetched back.
	const there = useMachineSource(workspace, own === undefined ? attached.file?.subject : undefined, on);
	const source = own?.source ?? there.source;
	const read = useShown(source, name, "small", on);
	const told = there.refused === undefined ? read : ({ kind: "refused", why: there.refused } as const);
	const about = useAbout(told);
	const failed = upload?.kind === "failed";
	const percent = upload?.kind === "sending" ? upload.percent : undefined;
	const state =
		upload === undefined
			? undefined
			: upload.kind === "held"
				? t("waits")
				: upload.kind === "sending"
					? t("uploading", upload.percent)
					: (upload.why ?? t("failed", name));
	// A chip whose file this page doesn't have: its name alone.
	const unknown = attached.file === undefined && own === undefined;
	const face = (
		<CardFace
			about={failed || unknown ? (state ?? "") : about}
			failed={failed}
			name={name}
			told={unknown ? NOTHING : told}
		/>
	);
	const spoken = [name, unknown || failed ? undefined : about, state].filter((each) => each !== undefined).join(", ");
	return (
		<li
			className={styles.item}
			data-file-preview={failed ? "failed" : percent !== undefined ? "uploading" : (told?.kind ?? "loading")}
			data-look={failed || unknown ? "plain" : lookOf(name)}
			ref={place}
		>
			{onOpen === undefined ? (
				<div aria-label={spoken} className={styles.card} role="img" title={name}>
					{face}
				</div>
			) : (
				<button
					aria-label={`${t("open", name)}, ${about}`}
					className={styles.card}
					data-file-preview-open=""
					onClick={(event) => onOpen(event.currentTarget)}
					title={name}
					type="button"
				>
					{face}
				</button>
			)}
			{percent === undefined ? null : (
				<div
					aria-label={t("uploading", percent)}
					aria-valuemax={100}
					aria-valuemin={0}
					aria-valuenow={percent}
					className={styles.progress}
					role="progressbar"
				>
					<div style={{ inlineSize: `${percent}%` }} />
				</div>
			)}
			<button
				aria-label={t("remove", name)}
				className={styles.remove}
				data-file-preview-remove=""
				onClick={onRemove}
				type="button"
			>
				<span>
					<CloseSmallIcon />
				</span>
			</button>
		</li>
	);
}

const NOTHING = { kind: "plain", size: 0 } as const;
