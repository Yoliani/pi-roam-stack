// The form a comment is written in: beside the selection, or in a sheet on a phone. Leaving it with something written
// keeps the comment, as only Cancel and Escape say no.

import { Button, Text, TextArea } from "@earendil-works/elanor-react";
import {
	Popover,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import styles from "./annotations.module.css";
import { LIMITS, type Passage } from "./contract.ts";
import { messages } from "./messages.ts";
import { lineOf, type Selected } from "./selection.tsx";

type Done = (text: string | undefined) => void;

/** The form for a new comment on `selected`. `onDone` gets what was written, or nothing. */
export function NewComment({ selected, onDone }: { readonly selected: Selected; readonly onDone: Done }) {
	return useNarrowViewport() ? (
		<InSheet onDone={onDone} selected={selected} />
	) : (
		<Beside onDone={onDone} selected={selected} />
	);
}

function Beside({ selected, onDone }: { readonly selected: Selected; readonly onDone: Done }) {
	const popup = usePopup();
	const { t } = useMessages(messages);
	const text = useRef("");
	const { onOpenChange } = popup;
	useEffect(() => onOpenChange(true), [onOpenChange]);
	// Back closes it by itself.
	const opened = useRef(false);
	const closed = useEffectEvent(() => onDone(text.current));
	useEffect(() => {
		if (popup.open) opened.current = true;
		else if (opened.current) closed();
	}, [popup.open]);
	return (
		<Popover.Root
			popup={{
				...popup,
				onOpenChange: (open, details) => {
					if (!open && details?.event instanceof globalThis.KeyboardEvent) onDone(undefined);
					else onOpenChange(open, details);
				},
			}}
		>
			<Popover.Portal>
				<Popover.Positioner
					align="center"
					anchor={{
						getBoundingClientRect: () => lineOf(selected.range) ?? selected.range.getBoundingClientRect(),
					}}
					side="bottom"
					sideOffset={8}
				>
					<Popover.Popup aria-label={t("commentLabel")} className={styles.popup} data-annotations-form="">
						<Form
							onDone={onDone}
							onText={(now) => {
								text.current = now;
							}}
							passages={selected.passages}
							save={t("add")}
						/>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

const SHEET = "comment";

function InSheet({ selected, onDone }: { readonly selected: Selected; readonly onDone: Done }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const text = useRef("");
	const said = useRef(false);
	const finish = useEffectEvent((now: string | undefined) => {
		if (said.current) return;
		said.current = true;
		onDone(now);
	});
	useEffect(() => sheet.open(SHEET, { ended: () => finish(text.current) }), [sheet.open]);
	const done: Done = (now) => {
		said.current = true;
		sheet.close();
		onDone(now);
	};
	return sheet.isOpen(SHEET) ? (
		<SheetFrame onClose={sheet.close} title={t("comment")}>
			<div data-annotations-form="">
				<Form
					onDone={done}
					onText={(now) => {
						text.current = now;
					}}
					passages={selected.passages}
					save={t("add")}
				/>
			</div>
		</SheetFrame>
	) : null;
}

/** A comment's text, with what it is about above it. `onText` hears every change. */
export function Form({
	passages,
	initial = "",
	save,
	onText,
	onDone,
}: {
	readonly passages: readonly Passage[];
	readonly initial?: string;
	readonly save: string;
	readonly onText?: (text: string) => void;
	readonly onDone: Done;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(initial);
	const blank = text.trim() === "";
	const keyed = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (!blank) onDone(text);
	};
	return (
		<div className={styles.form}>
			{passages.map(({ entry, quote }) => (
				<Text className={styles.quote} key={entry}>
					{quote}
				</Text>
			))}
			<TextArea
				aria-label={t("commentLabel")}
				autoFocus
				maxLength={LIMITS.text}
				onFocus={({ currentTarget: field }) => field.setSelectionRange(field.value.length, field.value.length)}
				onKeyDown={keyed}
				onValueChange={(now: string) => {
					setText(now);
					onText?.(now);
				}}
				placeholder={t("commentLabel")}
				rows={3}
				value={text}
			/>
			<div className={styles.actions}>
				<Button hierarchy="tertiary" onClick={() => onDone(undefined)}>
					{t("cancel")}
				</Button>
				<Button disabled={blank} onClick={() => onDone(text)}>
					{save}
				</Button>
			</div>
		</div>
	);
}
