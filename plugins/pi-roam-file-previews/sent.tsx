// The previews of sent messages. Which files a message carries comes from the conversation itself, through Pi's public
// feed. Where the message is on the page has no public way, so its row is found by the attributes below, which Pi's
// transcript marks its rows with; the previews are drawn in a place of their own before the message, and nothing of
// Pi's is replaced or changed. If a Pi update renames one, messages show their chips alone, as without this plugin.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, inputMentions } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, type ChatData, ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	createPortal,
	type EntryRecord,
	useAction,
	useHeld,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { AttacherProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CardFace, useAbout, useMachineSource, useOnScreen, useShown } from "./card.tsx";
import styles from "./file-previews.module.css";
import { LIMITS, lookOf } from "./kinds.ts";
import { messages } from "./messages.ts";
import { useOpen } from "./open.tsx";
import { useWanted } from "./preference.tsx";
import { FILE_MENTION, type FileMention, fileOf, isPreviewed, keyOf, nameOf } from "./subject.ts";

/** A row of the transcript, one of a message that is kept, the message in it, and a file's chip there. */
const ROW = "[data-row-key]";
const KEPT = '[data-row-key][data-scroll-anchor^="entry:"]';
const MESSAGE = "[data-transcript-user]";
const CHIP = `[data-mention-type="${FILE_MENTION}"]`;
const transcriptOf = (conversation: string) => `[data-transcript="${CSS.escape(conversation)}"]`;
/** This plugin's own place in a row. */
const PLACE = "data-file-previews-place";

const NO_READ = [] as const;
const NONE: readonly FileMention[] = [];

type Props = {
	readonly session: NonNullable<AttacherProps["where"]["session"]>;
	readonly conversation: ConversationKey;
};

export function SentPreviews(props: Props) {
	return useWanted() ? <InTranscript {...props} /> : null;
}

/** The files of `entry` that get a preview, each once. */
export function filesIn(entry: Pick<EntryRecord, "kind" | "data">): readonly FileMention[] {
	const mentions = entry.kind === ChatEntry.kind ? (entry.data as unknown as ChatData).mentions : inputMentions(entry);
	const files = new Map<string, FileMention>();
	for (const mention of mentions) {
		const file = fileOf(mention);
		if (file !== undefined && isPreviewed(file) && files.size < LIMITS.files) files.set(keyOf(file.subject), file);
	}
	return files.size === 0 ? NONE : [...files.values()];
}

/** One message's place: a new element before it in its row. */
type Place = { readonly element: HTMLElement; readonly entry: number; readonly files: readonly FileMention[] };

function InTranscript({ session, conversation }: Props) {
	const here = useRef<HTMLSpanElement>(null);
	const hold = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const feed = hold.kind === "ready" ? hold.held.can.read : undefined;
	const action = useAction();
	/** The files of each message seen; an entry never changes. */
	const known = useRef(new Map<number, readonly FileMention[]>());
	const [places, setPlaces] = useState<readonly Place[]>([]);
	const now = useRef<readonly Place[]>([]);

	/** Messages from before what the feed holds are asked for one by one, only those with a file's chip. */
	const ask = useEffectEvent(async (id: number) => {
		if (feed === undefined) return;
		known.current.set(id, NONE);
		const entry = id as EntryRecord["id"];
		const answer = await action.overlap((ctx) => feed.entries({ minEntry: entry, maxEntry: entry, limit: 1 }, ctx));
		const [found] = answer.kind === "done" ? (answer.value.items as readonly EntryRecord[]) : [];
		// Not known now: asked again when its row is looked at again.
		if (found === undefined) return void known.current.delete(id);
		known.current.set(id, filesIn(found));
		if (transcript.current !== null) look(transcript.current);
	});
	const transcript = useRef<Element | null>(null);

	/** Gives each message with files its place, and lets go of those whose row went. */
	const look = useEffectEvent((within: Element) => {
		const next = now.current.filter(({ element }) => element.isConnected);
		for (const row of within.querySelectorAll(KEPT)) {
			// Its own, or that of another message box of the same chat.
			if (row.querySelector(`[${PLACE}]`) !== null) continue;
			const message = row.querySelector(MESSAGE);
			if (message === null) continue;
			const entry = Number(row.getAttribute("data-scroll-anchor")?.slice("entry:".length));
			const files = known.current.get(entry);
			if (files === undefined && message.querySelector(CHIP) !== null) void ask(entry);
			if (files === undefined || files.length === 0) continue;
			const element = document.createElement("div");
			element.setAttribute(PLACE, message.getAttribute("data-align") ?? "start");
			element.className = styles.place!;
			message.before(element);
			next.push({ element, entry, files });
		}
		if (next.length === now.current.length && next.every((each, at) => each === now.current[at])) return;
		now.current = next;
		setPlaces(next);
	});

	const learn = useEffectEvent((entries: readonly EntryRecord[]) => {
		for (const entry of entries) {
			if (known.current.has(entry.id)) continue;
			const files = filesIn(entry);
			if (files.length > 0) known.current.set(entry.id, files);
		}
		if (transcript.current !== null) look(transcript.current);
	});
	const [onEntries] = useState(() => (entries: readonly EntryRecord[]) => learn(entries));

	useLayoutEffect(() => {
		const start = here.current;
		// Pi also draws the ways to attach outside a message box, for a message on its way: no chat is around that.
		if (start?.parentElement?.querySelector("[data-composer]") == null) return;
		const page = start.ownerDocument;
		const find = () => {
			transcript.current = null;
			for (let around = start.parentElement; around !== null; around = around.parentElement) {
				const found = around.querySelector(transcriptOf(conversation));
				if (found === null) continue;
				transcript.current = found;
				return;
			}
		};
		const observer = new MutationObserver((changes) => {
			const lost = transcript.current?.isConnected !== true;
			if (lost) {
				find();
				if (transcript.current === null) return;
			} else if (!changes.some(aboutRows)) return;
			// Before the page is painted, so a message comes with its previews.
			flushSync(() => look(transcript.current!));
		});
		find();
		if (transcript.current !== null) look(transcript.current);
		observer.observe(page.body, {
			attributes: true,
			attributeFilter: ["data-scroll-anchor"],
			childList: true,
			subtree: true,
		});
		return () => {
			observer.disconnect();
			for (const { element } of now.current) element.remove();
			now.current = [];
			setPlaces([]);
		};
	}, [conversation]);

	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const { open, look: quickLook } = useOpen(where);
	return (
		<>
			<span hidden ref={here} />
			{feed === undefined ? null : <Entries onEntries={onEntries} view={feed.view} />}
			{places.map(({ element, entry, files }) =>
				createPortal(<Files files={files} onOpen={open} workspace={session} />, element, String(entry)),
			)}
			{quickLook}
		</>
	);
}

/** Tells of the entries the feed holds. Alone, as the feed changes with every word of an answer, and they don't. */
function Entries(props: {
	readonly view: Parameters<typeof useWatch>[0];
	readonly onEntries: (entries: readonly EntryRecord[]) => void;
}) {
	const { view, onEntries } = props;
	const entries = (useWatch(view) as ConversationView | null | undefined)?.entries;
	useLayoutEffect(() => {
		if (entries !== undefined) onEntries(entries);
	}, [entries, onEntries]);
	return null;
}

/** Whether `change` brought or took a row, or changed what stands in one. */
function aboutRows({ type, target, addedNodes, removedNodes }: MutationRecord): boolean {
	if (type === "attributes") return true;
	if (target instanceof Element && target.matches(ROW)) return true;
	const isRow = (node: Node) => node instanceof Element && (node.matches(ROW) || node.querySelector(ROW) !== null);
	return [...addedNodes].some(isRow) || [...removedNodes].some(isRow);
}

function Files(props: {
	readonly files: readonly FileMention[];
	readonly workspace: WorkspaceId;
	readonly onOpen: ((file: FileMention, from: Element) => void) | undefined;
}) {
	const { files, workspace, onOpen } = props;
	const { t } = useMessages(messages);
	return (
		<ul
			aria-label={t("attached")}
			className={styles.grid}
			data-file-previews="message"
			data-lone={files.length === 1 ? "" : undefined}
		>
			{files.map((file) => (
				<Sent
					file={file}
					key={keyOf(file.subject)}
					lone={files.length === 1}
					onOpen={onOpen}
					workspace={workspace}
				/>
			))}
		</ul>
	);
}

/**
 * A lone picture wider than this many times its height is shown whole, with room above and below. Any other fills its
 * card: its height is fixed, so the chat doesn't move, and where its width doesn't fit, a little of its sides is cut.
 */
const WIDE = 2.5;

function Sent(props: {
	readonly file: FileMention;
	readonly lone: boolean;
	readonly workspace: WorkspaceId;
	readonly onOpen: ((file: FileMention, from: Element) => void) | undefined;
}) {
	const { file, lone, workspace, onOpen } = props;
	const { t } = useMessages(messages);
	const place = useRef<HTMLLIElement>(null);
	const on = useOnScreen(place);
	const name = nameOf(file.label);
	const there = useMachineSource(workspace, file.subject, on);
	const read = useShown(there.source, name, lone ? "large" : "tile", on);
	const told = there.refused === undefined ? read : ({ kind: "refused", why: there.refused } as const);
	const about = useAbout(told);
	const shape = lone && told?.kind === "picture" ? told.width / told.height : undefined;
	return (
		<li
			className={styles.item}
			data-file-preview={told?.kind ?? "loading"}
			data-look={lookOf(name)}
			ref={place}
			data-wide={shape !== undefined && shape > WIDE ? "" : undefined}
			style={shape === undefined ? undefined : { aspectRatio: shape, inlineSize: "auto" }}
		>
			<button
				aria-label={`${t("open", name)}, ${about}`}
				className={styles.card}
				data-file-preview-open=""
				disabled={onOpen === undefined}
				onClick={(event) => onOpen?.(file, event.currentTarget)}
				title={name}
				type="button"
			>
				<CardFace about={about} name={name} told={told} />
			</button>
		</li>
	);
}
