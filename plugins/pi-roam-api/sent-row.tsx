// A message sent with a key, in a session's transcript: the transcript draws the bubble and whose it is (the key's maker),
// this draws the words and which key they came with, so nobody takes them for typed.

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./api.module.css";
import { messages } from "./messages.ts";
import type { SentData } from "./own.ts";

/** The message's body (see the file's head). */
export function SentBody({ entry }: EntryRendererProps<SentData>) {
	const { t } = useMessages(messages);
	const { key, text } = entry.data;
	return (
		<div className={styles.sent} data-api-sent="">
			<p className={styles.said}>{text}</p>
			<Text className={styles.quiet}>{t("sentWith", key)}</Text>
		</div>
	);
}
