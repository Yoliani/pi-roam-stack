// What is selected in a chat, and the small Comment button beside it.

import { Button } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, createPortal, useCommandKeys, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./annotations.module.css";
import { CommentOnSelection } from "./commands.ts";
import type { Passage } from "./contract.ts";
import { messages } from "./messages.ts";
import { passagesIn, transcriptSelector, viewAround } from "./passages.ts";

export type Selected = { readonly passages: readonly Passage[]; readonly range: Range };

/**
 * The passages selected in the transcript of `conversation` around `place`; none while nothing is, or while a pointer
 * still selects.
 */
export function useSelected(place: Element | null, conversation: string) {
	const [selected, setSelected] = useState<Selected>();
	/** A finger on the button: on some phones that takes the selection away before the press ends. */
	const pressed = useRef(false);
	useEffect(() => {
		if (place === null) return;
		const page = place.ownerDocument;
		let selecting = false;
		let row: MutationObserver | undefined;
		const read = () => {
			if (pressed.current) return;
			row?.disconnect();
			const selection = page.getSelection();
			const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
			const transcript = viewAround(place, conversation)?.querySelector(transcriptSelector(conversation));
			if (range === undefined || range.collapsed || !transcript) return setSelected(undefined);
			const passages = passagesIn(transcript, range);
			setSelected(passages.length === 0 ? undefined : { passages, range: range.cloneRange() });
			// A message still being written can't be commented on. Once it is whole, its row says so.
			const start = range.startContainer.parentElement?.closest("[data-row-key]");
			if (passages.length > 0 || !start) return;
			row = new MutationObserver(read);
			row.observe(start, { attributes: true, attributeFilter: ["data-scroll-anchor"] });
		};
		const changed = () => {
			if (!selecting) read();
		};
		const down = ({ pointerType }: globalThis.PointerEvent) => {
			selecting = pointerType === "mouse";
		};
		const up = () => {
			if (!selecting) return;
			selecting = false;
			// A press on a selection clears it only after the pointer is up.
			setTimeout(read);
		};
		page.addEventListener("selectionchange", changed);
		page.addEventListener("pointerdown", down, true);
		page.addEventListener("pointerup", up, true);
		page.addEventListener("pointercancel", up, true);
		return () => {
			row?.disconnect();
			page.removeEventListener("selectionchange", changed);
			page.removeEventListener("pointerdown", down, true);
			page.removeEventListener("pointerup", up, true);
			page.removeEventListener("pointercancel", up, true);
		};
	}, [place, conversation]);
	return { selected, clear: () => setSelected(undefined), pressed };
}

/** Where the last line of `range` in sight is; none while all of it is scrolled away. */
export function lineOf(range: Range): DOMRect | undefined {
	const start = range.startContainer;
	const list = (start instanceof Element ? start : start.parentElement)?.closest("[data-transcript]");
	const room = list?.getBoundingClientRect();
	if (room === undefined) return undefined;
	return [...range.getClientRects()].findLast(
		({ top, bottom, width }) => width > 0 && bottom > room.top && top < room.bottom,
	);
}

export function CommentButton({
	selected,
	pressed,
	onPress,
}: {
	readonly selected: Selected;
	readonly pressed: { current: boolean };
	readonly onPress: () => void;
}) {
	const { t } = useMessages(messages);
	const keys = useCommandKeys(CommentOnSelection);
	const [at, setAt] = useState<{ readonly left: number; readonly top: number }>();
	const box = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const place = () => {
			const line = lineOf(selected.range);
			const size = box.current?.getBoundingClientRect();
			if (line === undefined || size === undefined) return setAt(undefined);
			// A phone's own menu stands above the selection, and its handles hang below it.
			const gap = matchMedia("(pointer: coarse)").matches ? 28 : 6;
			const below = line.bottom + gap;
			const top = below + size.height > innerHeight - 8 ? line.top - size.height - gap : below;
			const left = Math.max(8, Math.min(line.right - size.width / 2, innerWidth - size.width - 8));
			setAt((was) => (was?.left === left && was.top === top ? was : { left, top }));
		};
		place();
		addEventListener("scroll", place, true);
		addEventListener("resize", place);
		return () => {
			removeEventListener("scroll", place, true);
			removeEventListener("resize", place);
		};
	}, [selected]);
	// The press must leave the selection and the focus where they are.
	const hold = (event: PointerEvent) => {
		event.preventDefault();
		pressed.current = true;
	};
	// A finger's press acts as it lifts: a phone may take the selection, and this button with it, before the click.
	const lifted = (event: TouchEvent<HTMLButtonElement>) => {
		const finger = event.changedTouches[0];
		const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
		if (finger === undefined || finger.clientX < left || finger.clientX > right) return;
		if (finger.clientY < top || finger.clientY > bottom) return;
		event.preventDefault();
		onPress();
	};
	const release = () => {
		// After the click, which comes last.
		setTimeout(() => {
			pressed.current = false;
		});
	};
	return createPortal(
		<div
			className={styles.action}
			data-annotations-action=""
			ref={box}
			style={at === undefined ? { visibility: "hidden" } : at}
		>
			<Button
				hierarchy="secondary"
				iconStart={<ChatBubbleIcon />}
				onClick={onPress}
				onMouseDown={(event) => event.preventDefault()}
				onPointerCancel={release}
				onPointerDown={hold}
				onPointerUp={release}
				onTouchEnd={lifted}
				title={keys ?? undefined}
			>
				{t("comment")}
			</Button>
		</div>,
		document.body,
	);
}
