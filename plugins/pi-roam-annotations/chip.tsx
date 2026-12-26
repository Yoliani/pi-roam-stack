// The comments where a message shows them: in the message box a chip with their number; in the chat, once sent, each
// with the words it is about.

import { Chip } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ChipProps } from "@earendil-works/pi-roam/v1/web/mentions";
import styles from "./annotations.module.css";
import type { Comment } from "./contract.ts";
import { messages } from "./messages.ts";

export type Subject = { comments: Comment[] };

export function CommentsChip({ subject: { comments }, place, WithTooltip }: ChipProps<Subject>) {
	const { t } = useMessages(messages);
	if (place === "composer")
		return (
			<WithTooltip
				render={<Chip.Root data-annotations-chip="" density="compact" variant="soft" />}
				tooltip={t("goesWith")}
			>
				<Chip.Icon>
					<ChatBubbleIcon />
				</Chip.Icon>
				<Chip.Label>{t("count", comments.length)}</Chip.Label>
			</WithTooltip>
		);
	// Inside a message's paragraph, which takes only text: spans, no list.
	return (
		<span className={styles.sent} data-annotations-sent="">
			{comments.map(({ id, passages, text }) => (
				<span className={styles.sentOne} key={id}>
					{passages.map(({ entry, quote }) => (
						<q className={styles.quote} key={entry}>
							{quote}
						</q>
					))}
					<span>{text}</span>
				</span>
			))}
		</span>
	);
}

/** The comments as text, for a copy of the message. */
export const copied = ({ comments }: Subject): string =>
	comments
		.map(({ passages, text }) => {
			const quotes = passages.map(({ quote }) => `> ${quote.replaceAll("\n", "\n> ")}`);
			return `${quotes.join("\n\n")}\n\n${text}`;
		})
		.join("\n\n");
