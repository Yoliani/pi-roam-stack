// A chat as its people hear it: who said what, without tool calls, thinking, files or what a mention held.
// Adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import type { Context, PersonId, ThingId } from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { AssistantEntry, type Conversation, type EntryId, type EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { AGENT } from "../agent-text.ts";
import { GuestLetter, GuestMention, GuestPost, type Line } from "../contract.ts";

export type Spoken = Line & {
	/** The person who said it, and the guests they picked with `@`. */
	readonly person?: PersonId;
	readonly tagged: readonly ThingId[];
};

type Part = { readonly type: string; readonly text?: string };

function textOf(content: unknown): string {
	if (typeof content === "string") return content.trim();
	if (!Array.isArray(content)) return "";
	return (content as readonly Part[])
		.flatMap(({ type, text }) => (type === "text" ? [text ?? ""] : type === "image" ? ["[image]"] : []))
		.join("\n")
		.trim();
}

const tagged = (mentions: readonly { readonly type: string; readonly subject: unknown }[]): readonly ThingId[] =>
	// Cast: a mention of this type is stored only after its subject was checked.
	mentions.flatMap(({ type, subject }) => (type === GuestMention.name ? [(subject as { guest: ThingId }).guest] : []));

/** The answer that ended a turn; its notes between tool calls are the agent's own business. */
export function finalAnswer(entry: EntryRecord): string {
	const message = AssistantEntry.is(entry) ? entry.model?.[0] : undefined;
	if (message?.role !== "assistant" || (message.stopReason !== "stop" && message.stopReason !== "length")) return "";
	return textOf(message.content);
}

function spokenBy(entry: EntryRecord): Spoken | undefined {
	const at = { entry: entry.id as number, tagged: [] };
	if (ChatEntry.is(entry)) {
		const { author, said, mentions } = entry.data;
		return { ...at, who: author.name, text: said, by: "person", person: author.person, tagged: tagged(mentions) };
	}
	const answer = finalAnswer(entry);
	if (answer !== "") return { ...at, who: AGENT, text: answer, by: "pi" };
	const author = inputAuthor(entry);
	if (author === undefined || author.kind === "subagent" || author.kind === "conversation") return undefined;
	if (GuestPost.is(entry) || GuestLetter.is(entry)) {
		// Cast: only this plugin writes its entries.
		const post = drawnInput(entry)?.data as { readonly text: string } | undefined;
		return post === undefined ? undefined : { ...at, who: author.name, text: post.text, by: "guest" };
	}
	const content = entry.model?.[0]?.content;
	const text = Array.isArray(content) ? textOf(saidParts(content as readonly Part[], entry)) : "";
	if (text === "") return undefined;
	if (author.kind !== "person") return { ...at, who: author.name, text, by: "agent" };
	return {
		...at,
		who: author.name,
		text,
		by: "person",
		person: author.person,
		tagged: tagged(inputMentions(entry)),
	};
}

/** Oldest first. */
export const spoken = (entries: readonly EntryRecord[]): Spoken[] => entries.flatMap((entry) => spokenBy(entry) ?? []);

export const lineOf = ({ entry, who, text, by }: Spoken): Line => ({ entry, who, text, by });

/** When an entry was said, in ms; 0 for one that doesn't say. */
export const saidAt = (entry: EntryRecord): number =>
	ChatEntry.is(entry) ? Number(entry.data.sentAt) : (entry.model?.[0]?.timestamp ?? 0);

const PAGE = 100;
const SCANS = 20;

/** Everything after an entry. */
export async function entriesAfter(
	conversation: Conversation,
	after: number,
	context: Context,
): Promise<EntryRecord[]> {
	const found: EntryRecord[] = [];
	let cursor: Parameters<Conversation["entries"]>[2];
	do {
		const query = { minEntryId: (after + 1) as EntryId, order: "ascending" } as const;
		const page = await conversation.entries(query, PAGE, cursor, context);
		found.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined);
	return found;
}

/** Whether an answer of the chat's agent is one to a guest's message to it, alone or among others. */
export async function answersLetter(conversation: Conversation, answer: number, context: Context): Promise<boolean> {
	let cursor: Parameters<Conversation["entries"]>[2];
	do {
		const query = { maxEntryId: (answer - 1) as EntryId, order: "descending" } as const;
		const page = await conversation.entries(query, PAGE, cursor, context);
		for (const entry of page.items) {
			if (GuestLetter.is(entry)) return true;
			if (finalAnswer(entry) !== "") return false;
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return false;
}

/** When a person last wrote in this chat, in ms; 0 for not since `since`. */
export async function personWroteAt(conversation: Conversation, since: number, context: Context): Promise<number> {
	let cursor: Parameters<Conversation["entries"]>[2];
	do {
		const page = await conversation.entries({ order: "descending" }, PAGE, cursor, context);
		for (const entry of page.items) {
			const at = saidAt(entry);
			if (spokenBy(entry)?.by === "person") return at > since ? at : 0;
			// One that doesn't say when it was says nothing of how far back this is.
			if (at > 0 && at <= since) return 0;
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return 0;
}

/** The last `most` things said before an entry (`undefined`: until now). */
export async function linesBefore(
	conversation: Conversation,
	before: number | undefined,
	most: number,
	context: Context,
): Promise<Line[]> {
	if (before !== undefined && before <= 1) return [];
	const entries: EntryRecord[] = [];
	let cursor: Parameters<Conversation["entries"]>[2];
	for (let scan = 0; scan < SCANS; scan++) {
		const query = {
			...(before === undefined ? {} : { maxEntryId: (before - 1) as EntryId }),
			order: "descending",
		} as const;
		const page = await conversation.entries(query, PAGE, cursor, context);
		entries.unshift(...page.items.toReversed());
		cursor = page.next;
		if (cursor === undefined || spoken(entries).length >= most) break;
	}
	return spoken(entries).slice(-most).map(lineOf);
}
