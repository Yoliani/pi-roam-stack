// The comments not sent yet, and how they go with the message.
//
// They are kept twice. In a page slot of the plugin's own: that is the list the person sees, one for each conversation,
// in this browser's storage for this person alone. And as one mention in the message box's draft: what is in there goes
// with the next message. Pi sends that draft, gives it back when a send fails, queues it, and keeps it over a reload.
// The list holds everything the box holds, never less, so nothing is lost when the box is emptied. A comment leaves the
// list when the person removes it, or once the conversation shows a message that carries it.

import type { ComposerActions } from "@earendil-works/elanor-react";
import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import { inputMentions } from "@earendil-works/pi-roam/v1/harness";
import { type ChatData, ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationView, plugin } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { type Comment, Comments, CommentsMention, inOrder } from "./contract.ts";
import { annotationsPlugin } from "./plugin.ts";

/** By `<session>/<conversation>`. The person's own words: a full storage gives them up last. */
export const Pending = plugin(annotationsPlugin.name).pageSlot<readonly Comment[]>("pending", {
	initial: [],
	stored: { version: 1, schema: Comments, evict: "last" },
});

/** Whether the list above the message box is open. */
export const ListOpen = plugin(annotationsPlugin.name).pageSlot<boolean>("list-open", { initial: false });

type Segment = string | MentionChip;
export type Box = Pick<ComposerActions<MentionChip>, "getValue" | "insert">;

const isOurs = (segment: Segment): segment is MentionChip =>
	typeof segment !== "string" && segment.kind === "mention" && segment.type === CommentsMention.name;

/** The comments a mention's subject holds: none for one this version can't read. */
function commentsOf({ type, subject }: { readonly type: string; readonly subject: unknown }): readonly Comment[] {
	if (type !== CommentsMention.name || checkValue(CommentsMention.subject, subject) !== undefined) return [];
	return (subject as { readonly comments: readonly Comment[] }).comments;
}

/** The comments in the message box, each once. */
export function commentsIn(value: readonly Segment[]): readonly Comment[] {
	const found = new Map<string, Comment>();
	for (const segment of value) if (isOurs(segment)) for (const each of commentsOf(segment)) found.set(each.id, each);
	return [...found.values()];
}

export const sameComments = (a: readonly Comment[], b: readonly Comment[]): boolean =>
	a === b || (a.length === b.length && JSON.stringify(a) === JSON.stringify(b));

/**
 * The list once it knows what is in the box. A comment only the box has came back into it: a queued message taken back
 * to edit, an undo. One that says something else there was changed by an undo. The list itself where nothing differs.
 */
export function withBox(list: readonly Comment[], box: readonly Comment[]): readonly Comment[] {
	const inBox = new Map(box.map((each) => [each.id, each]));
	const listed = new Set(list.map(({ id }) => id));
	const next = inOrder([
		...list.map((each) => inBox.get(each.id) ?? each),
		...box.filter(({ id }) => !listed.has(id)),
	]);
	return sameComments(list, next) ? list : next;
}

/** The most characters of comments a mention's label says. */
const LABEL = 1_000;

/**
 * A mention's label, which the message says in its text: `count` and what the comments say. Pi's search, a later read
 * of the conversation and a page without this plugin show that text alone. The quotes stay out of it: in the message's
 * own text they would read as the person's words.
 */
export function labelOf(comments: readonly Comment[], count: string): string {
	const said = comments.map(({ text }) => text.replace(/\s+/g, " ")).join(" · ");
	return `${count}: ${said.length > LABEL ? `${said.slice(0, LABEL).replace(/[\uD800-\uDBFF]$/, "")}…` : said}`;
}

/** The label of the box's mention; none without one. */
export const labelIn = (value: readonly Segment[]): string | undefined => value.find(isOurs)?.label;

/** Puts exactly `comments` in the message box: in place of those there, else at its end. `count` says how many. */
export function putInBox(box: Box, comments: readonly Comment[], count: string): void {
	const value = box.getValue();
	const places: { readonly start: number; readonly end: number }[] = [];
	let at = 0;
	for (const [index, segment] of value.entries()) {
		const start = at;
		at += typeof segment === "string" ? segment.length : 1;
		if (!isOurs(segment)) continue;
		const next = value[index + 1];
		// The space that came with it goes with it.
		places.push({ start, end: typeof next === "string" && next.startsWith(" ") ? at + 1 : at });
	}
	// Nothing to change: the caret stays where the person writes.
	if (places.length === 1 && sameComments(commentsIn(value), inOrder(comments))) return;
	const [first, ...rest] = places;
	for (const place of rest.reverse()) box.insert("", { at: place });
	if (comments.length === 0) {
		if (first !== undefined) box.insert("", { at: first });
		return;
	}
	const ordered = inOrder(comments);
	const chip: MentionChip = {
		kind: "mention",
		id: crypto.randomUUID(),
		label: labelOf(ordered, count),
		type: CommentsMention.name,
		subject: { comments: ordered } as unknown as JsonValue,
	};
	if (first === undefined) box.insert(chip, { at: "end", space: true });
	else box.insert(chip, { at: { start: first.start, end: first.start + 1 } });
}

/** Takes the words a mention turns into on Backspace out of the box: they are in the list already. */
export function takeWords(box: Box, label: string): void {
	let at = 0;
	for (const segment of box.getValue()) {
		const found = typeof segment === "string" ? segment.indexOf(`@${label}`) : -1;
		if (found >= 0) {
			box.insert("", { at: { start: at + found, end: at + found + label.length + 1 } });
			return;
		}
		at += typeof segment === "string" ? segment.length : 1;
	}
}

/** The ids of the comments that messages of this conversation carry, sent or queued. */
export function sentIn(view: ConversationView | null): ReadonlySet<string> {
	const ids = new Set<string>();
	if (view === null) return ids;
	const inbox = view.docs["pi.inbox"] as { readonly items?: readonly { readonly entry?: EntryLike }[] } | undefined;
	const queued = inbox?.items?.flatMap(({ entry }) => (entry === undefined ? [] : [entry])) ?? [];
	for (const entry of [...view.entries, ...queued]) {
		const mentions =
			entry.kind === ChatEntry.kind ? (entry.data as unknown as ChatData).mentions : inputMentions(entry);
		for (const mention of mentions) for (const { id } of commentsOf(mention)) ids.add(id);
	}
	return ids;
}

type EntryLike = { readonly kind: string; readonly data?: unknown };
