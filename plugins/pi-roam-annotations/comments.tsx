// Comments in one conversation: this part stands in its message box, which gives it the draft, and draws the button at
// the selection, the form and the list from there.

import { announce, Composer } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	createPortal,
	navigate,
	slotOf,
	useCommand,
	useHeld,
	useHost,
	useMessages,
	usePageSlot,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { use, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fits } from "./agent-text.ts";
import { CommentOnSelection } from "./commands.ts";
import { type Comment, inOrder, LIMITS, type Passage } from "./contract.ts";
import { ListPlace } from "./dock.tsx";
import { NewComment } from "./form.tsx";
import { List } from "./list.tsx";
import { useMarks } from "./marks.ts";
import { messages } from "./messages.ts";
import { bringToSight, rangeOf, rowSelector, transcriptSelector, viewAround } from "./passages.ts";
import { commentsIn, labelIn, Pending, putInBox, sameComments, sentIn, takeWords, withBox } from "./pending.ts";
import { CommentButton, type Selected, useSelected } from "./selection.tsx";

/** How long an emptied box counts as sending, while the chat doesn't show the message yet. */
const SENDING_MS = 10_000;
/** How long the passage gone to stays marked. */
const GONE_TO_MS = 2_500;

/** How often, and how many times, a passage's message is looked for once Pi was asked for it. */
const LOOK_MS = 250;
const LOOKS = 40;

const NONE: readonly Passage[] = [];
const NO_READ = [] as const;

/** Comments work in a session's message box: a new session has no messages. */
export function CommentsPart({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined || conversation === undefined ? null : (
		<InConversation conversation={conversation} key={`${session}/${conversation}`} session={session} />
	);
}

type Place = { readonly session: SessionId; readonly conversation: ConversationKey };

function InConversation({ session, conversation }: Place) {
	const { t } = useMessages(messages);
	const box = Composer.useActions<MentionChip>();
	const { empty } = Composer.useStatus();
	const inBox = Composer.useValue<MentionChip, readonly Comment[]>(commentsIn, sameComments);
	const slot = slotOf(useHost(), Pending, `${session}/${conversation}`);
	const ready = useSyncExternalStore(slot.subscribe, slot.ready);
	const [list] = usePageSlot(Pending, `${session}/${conversation}`);
	const [here, setHere] = useState<HTMLElement | null>(null);
	const [writing, setWriting] = useState<Selected>();
	const [unsaved, setUnsaved] = useState(false);
	const [full, setFull] = useState(false);
	const { selected, clear, pressed } = useSelected(here, conversation);
	const place = use(ListPlace);

	/** The list says `next`, and the box holds those of `boxed` that are in it. */
	const change = (next: readonly Comment[], boxed: ReadonlySet<string>) => {
		setFull(false);
		if (next.length === 0) slot.remove();
		setUnsaved(next.length > 0 && !slot.set(inOrder(next)));
		const go = next.filter(({ id }) => boxed.has(id));
		putInBox(box, go, t("count", go.length));
	};
	const boxed = useMemo(() => new Set(inBox.map(({ id }) => id)), [inBox]);
	const away = useMemo(() => new Set(list.map(({ id }) => id).filter((id) => !boxed.has(id))), [list, boxed]);

	// What came back into the box is a comment to send again.
	useEffect(() => {
		if (ready) slot.set((now) => withBox(now, inBox));
	}, [ready, slot, inBox]);

	// The comments left the box. If all else went with them, a send took them; if not, the person took them out.
	const [sending, setSending] = useState(false);
	const label = Composer.useValue<MentionChip, string | undefined>(labelIn);
	const before = useRef<string>(undefined);
	useEffect(() => {
		const was = before.current;
		before.current = label;
		if (label !== undefined) return setSending(false);
		if (was === undefined) return;
		if (!empty) return takeWords(box, was);
		setSending(true);
	}, [label, empty, box]);
	useEffect(() => {
		if (!sending) return;
		const timer = setTimeout(() => setSending(false), SENDING_MS);
		return () => clearTimeout(timer);
	}, [sending]);

	const say = (words: string) => announce(words, here ?? document.body);
	const add = ({ passages }: Selected, text: string) => {
		const comment: Comment = { id: uuidv7(), passages: [...passages], text: text.trim() };
		change([...list, comment], new Set([...boxed, comment.id]));
		say(t("added"));
	};
	const start = () => {
		if (selected === undefined) return;
		// Asked before it is written, with room for the longest: what is written is never refused.
		const room = fits([...list, { id: "new", passages: [...selected.passages], text: "x".repeat(LIMITS.text) }]);
		setFull(!room);
		if (room) setWriting(selected);
		clear();
	};
	useCommand(CommentOnSelection, selected === undefined ? undefined : start);

	const [now, setNow] = useState(NONE);
	useEffect(() => {
		if (now === NONE) return;
		const timer = setTimeout(() => setNow(NONE), GONE_TO_MS);
		return () => clearTimeout(timer);
	}, [now]);
	const show = (passage: Passage): boolean => {
		const transcript = here && viewAround(here, conversation)?.querySelector(transcriptSelector(conversation));
		const row = transcript?.querySelector(rowSelector(passage.entry));
		if (!row) return false;
		setNow([passage]);
		bringToSight(rangeOf(row, passage)?.startContainer.parentElement ?? row);
		return true;
	};
	/** A passage in a part of the chat that isn't drawn: Pi's own link brings its message, then this its words. */
	const [awaited, setAwaited] = useState<Passage>();
	const look = useEffectEvent(show);
	useEffect(() => {
		if (awaited === undefined) return;
		let left = LOOKS;
		const timer = setInterval(() => {
			if (look(awaited) || --left === 0) setAwaited(undefined);
		}, LOOK_MS);
		return () => clearInterval(timer);
	}, [awaited]);
	const goTo = (passage: Passage, href: string) => {
		if (show(passage)) return;
		navigate(href);
		setAwaited(passage);
	};
	const marked = useMemo(
		() => [...list.flatMap(({ passages }) => passages), ...(writing?.passages ?? NONE)],
		[list, writing],
	);
	useMarks(here, conversation, marked, now);

	const shown =
		list.length === 0 && !full ? null : (
			<List
				away={away}
				comments={list}
				conversation={conversation}
				full={full}
				onClear={() => {
					change([], boxed);
					say(t("removed"));
				}}
				onEdit={(comment, text) => {
					const next = list.map((each) => (each.id === comment.id ? { ...each, text: text.trim() } : each));
					const room = fits(next);
					if (room) change(next, boxed);
					else setFull(true);
					return room;
				}}
				onGoTo={goTo}
				onPutBack={() => change(list, new Set(list.map(({ id }) => id)))}
				onRemove={(comment) => {
					change(
						list.filter(({ id }) => id !== comment.id),
						boxed,
					);
					say(t("removed"));
				}}
				sending={sending}
				session={session}
				unsaved={unsaved}
			/>
		);
	return (
		<>
			<span hidden ref={setHere} />
			{place === null ? shown : createPortal(shown, place)}
			{selected !== undefined && writing === undefined ? (
				<CommentButton onPress={start} pressed={pressed} selected={selected} />
			) : null}
			{writing === undefined ? null : (
				<NewComment
					onDone={(text) => {
						setWriting(undefined);
						if (text !== undefined && text.trim() !== "") add(writing, text);
					}}
					selected={writing}
				/>
			)}
			{ready && away.size > 0 ? (
				<Sent
					away={away}
					conversation={conversation}
					onSent={(ids) =>
						change(
							list.filter(({ id }) => !ids.has(id)),
							boxed,
						)
					}
					session={session}
				/>
			) : null}
		</>
	);
}

/** Looks for the comments of `away` in the conversation: those a message there carries are sent, and leave the list. */
function Sent({
	session,
	conversation,
	away,
	onSent,
}: Place & { readonly away: ReadonlySet<string>; readonly onSent: (ids: ReadonlySet<string>) => void }) {
	const hold = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const view = useWatch(hold.kind === "ready" ? hold.held.can.read?.view : undefined) as
		| ConversationView
		| null
		| undefined;
	const entries = view?.entries;
	const inbox = view?.docs["pi.inbox"];
	// Both keep their identity while an answer is written.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `view` is a new object at every word of an answer.
	const sent = useMemo(() => sentIn(view ?? null), [entries, inbox]);
	const found = [...away].some((id) => sent.has(id));
	useEffect(() => {
		if (found) onSent(sent);
	}, [found, sent, onSent]);
	return null;
}
