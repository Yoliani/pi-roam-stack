// The comments to send, above the message box: a line with their number, which opens to all of them.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ChatBubbleIcon,
	DeleteIcon,
	EditIcon,
	ExpandMoreIcon,
	useMessages,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useState } from "react";
import styles from "./annotations.module.css";
import type { Author, Comment, Passage } from "./contract.ts";
import { Form } from "./form.tsx";
import { messages } from "./messages.ts";
import { ListOpen } from "./pending.ts";

export type ListProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly comments: readonly Comment[];
	/** Those that would not go with the next message. */
	readonly away: ReadonlySet<string>;
	/** They left the box a moment ago, as a send takes them. */
	readonly sending: boolean;
	readonly unsaved: boolean;
	readonly full: boolean;
	/** Answers whether it was taken: a message may have no room for it. */
	readonly onEdit: (comment: Comment, text: string) => boolean;
	readonly onRemove: (comment: Comment) => void;
	readonly onClear: () => void;
	readonly onPutBack: () => void;
	/** `href` is Pi's link to the passage's message. */
	readonly onGoTo: (passage: Passage, href: string) => void;
};

export function List(props: ListProps) {
	const { t } = useMessages(messages);
	const { comments, away, sending } = props;
	const [open, setOpen] = usePageSlot(ListOpen);
	const [editing, setEditing] = useState<string>();
	const id = useId();
	const narrow = useNarrowViewport();
	// On a phone the open list covers most of the chat.
	const goTo: ListProps["onGoTo"] = (passage, href) => {
		if (narrow) setOpen(false);
		props.onGoTo(passage, href);
	};
	return (
		<section aria-label={t("toSend", comments.length)} className={styles.list} data-annotations-list="">
			<div className={styles.head}>
				<button
					aria-controls={id}
					aria-expanded={open}
					className={styles.toggle}
					data-annotations-toggle=""
					onClick={() => setOpen(!open)}
					type="button"
				>
					<ChatBubbleIcon />
					<span className={styles.count}>{t("toSend", comments.length)}</span>
					{open ? null : <span className={styles.first}>{comments.at(-1)?.text}</span>}
					<ExpandMoreIcon className={styles.arrow} />
				</button>
				{sending && away.size > 0 ? (
					<Text className={styles.faded} role="status">
						{t("sending")}
					</Text>
				) : null}
			</div>
			{away.size > 0 && !sending ? (
				<div className={styles.note} data-annotations-away="">
					<Text>{t("away", away.size)}</Text>
					<Button density="compact" hierarchy="tertiary" onClick={props.onPutBack}>
						{t("putBack")}
					</Button>
				</div>
			) : null}
			{props.full ? (
				<Text className={styles.note} role="alert">
					{t("full")}
				</Text>
			) : null}
			{props.unsaved ? <Text className={styles.note}>{t("unsaved")}</Text> : null}
			<div hidden={!open} id={id}>
				<ul className={styles.rows}>
					{comments.map((comment) => (
						<li className={styles.row} data-annotations-comment={comment.id} key={comment.id}>
							{editing === comment.id ? (
								<Form
									initial={comment.text}
									onDone={(text) => {
										if (text === undefined || props.onEdit(comment, text)) setEditing(undefined);
									}}
									passages={comment.passages}
									save={t("save")}
								/>
							) : (
								<>
									<div className={styles.body}>
										{comment.passages.map((passage) => (
											<GoTo
												conversation={props.conversation}
												key={passage.entry}
												onGoTo={goTo}
												passage={passage}
												session={props.session}
											/>
										))}
										<Text className={styles.said}>{comment.text}</Text>
									</div>
									<IconButton
										aria-label={t("edit")}
										density="default"
										disabled={sending && away.has(comment.id)}
										hierarchy="tertiary"
										onClick={() => setEditing(comment.id)}
									>
										<EditIcon />
									</IconButton>
									<IconButton
										aria-label={t("remove")}
										density="default"
										disabled={sending && away.has(comment.id)}
										hierarchy="tertiary"
										onClick={() => props.onRemove(comment)}
									>
										<DeleteIcon />
									</IconButton>
								</>
							)}
						</li>
					))}
				</ul>
				{comments.length > 1 ? (
					<div className={styles.foot}>
						<Button density="compact" disabled={sending} hierarchy="tertiary" onClick={props.onClear}>
							{t("clear")}
						</Button>
					</div>
				) : null}
			</div>
		</section>
	);
}

/** A passage's words. A press shows them in the chat, also where that part of it is not loaded. */
function GoTo({
	session,
	conversation,
	passage,
	onGoTo,
}: Pick<ListProps, "session" | "conversation" | "onGoTo"> & { readonly passage: Passage }) {
	const { t } = useMessages(messages);
	const who = useAuthor();
	const quote = passage.quote.replace(/\s+/g, " ");
	return (
		<TranscriptEntryLink conversation={conversation} entry={passage.entry as never} session={session}>
			{(href) => (
				<button
					aria-label={`${who(passage.author)}. ${t("goTo", quote.slice(0, 120))}`}
					className={styles.goTo}
					data-annotations-go-to=""
					onClick={() => onGoTo(passage, href)}
					type="button"
				>
					<span className={styles.who}>{who(passage.author)}</span>
					<span className={styles.excerpt}>{quote}</span>
				</button>
			)}
		</TranscriptEntryLink>
	);
}

function useAuthor(): (author: Author) => string {
	const { t } = useMessages(messages);
	return (author) =>
		author.kind === "agent" ? t("agent") : author.kind === "me" ? t("you") : author.name || t("someone");
}
