// What a guest said, under its name. It is another party's text: its HTML shows as text, and a picture in it is a link,
// so that reading it loads nothing from anywhere.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Callable } from "../contract.ts";
import { messages } from "../messages.ts";
import { Face } from "./face.tsx";
import styles from "./guests.module.css";

export function Post({ guest, text }: { readonly guest: ThingId; readonly text: string }) {
	const hold = useHeld(Callable, {}, ["guests"]);
	const found = hold.kind === "ready" ? hold.held.data.guests.find((each) => each.guest === guest) : undefined;
	return (
		<div className={styles.post} data-guest-post>
			{found === undefined || found.face === "" ? null : <Face face={found.face} large />}
			<div className={styles.said}>
				<Markdown text={text} components={imageLinks} breaks />
			</div>
		</div>
	);
}

/** What went out to a guest that wrote to this captain, for the people here. */
export function Answered({ name, text }: { readonly name: string; readonly text: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.answer} data-guest-letter-answer>
			<div className={styles.seat}>{t("letterAnswer", name)}</div>
			<Markdown breaks components={imageLinks} text={text} />
		</div>
	);
}
