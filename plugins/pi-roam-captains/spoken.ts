// What one entry of a conversation says, and whether it tags captains: read by the server in another session, and by a
// session's own worker as it is written.

import {
	AssistantEntry,
	checkValue,
	epochOf,
	type PersonId,
	type RequestId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { Said } from "./contract.ts";
import { CaptainMention } from "./tag.ts";

/** The most characters of one entry in the words quoted. */
const ENTRY_MAX = 8_000;

/** Something said, with the person who said it. */
export type Quoted = Said & { readonly person?: PersonId };

/** `isStep`: an agent's words on the way, not its answer. */
export type Line = Quoted & { readonly request?: RequestId; readonly isStep?: boolean };

/** What entry `entry` says; `undefined` for one without words of its own: a tool's result, a system note. */
export function lineOf(entry: EntryRecord): Line | undefined {
	const { id, kind } = entry;
	const message = entry.model?.[0];
	const at = message === undefined ? null : epochOf(message.timestamp);
	if (kind === "pi.things.request") {
		// Cast: the sessions plugin writes this kind, always with the request.
		return { entry: id, at, from: "note", text: "", request: (entry.data as { request: RequestId }).request };
	}
	if (ChatEntry.is(entry)) {
		const { author, said, sentAt } = entry.data;
		return { entry: id, at: sentAt, from: "person", name: author.name, person: author.person, text: cut(said) };
	}
	if (kind === "pi.compaction") return { entry: id, at, from: "note", text: "[earlier context was summarised here]" };
	if (AssistantEntry.is(entry) && message?.role === "assistant") {
		const text = message.content
			.map((part) => (part.type === "text" ? part.text : part.type === "toolCall" ? `[tool: ${part.name}]` : ""))
			.filter((words) => words.trim() !== "")
			.join("\n");
		if (text !== "")
			return { entry: id, at, from: "agent", text: cut(text), isStep: message.stopReason === "toolUse" };
		return message.stopReason === "error" ? { entry: id, at, from: "note", text: "[this answer failed]" } : undefined;
	}
	if (message?.role !== "user") return undefined;
	const author = inputAuthor(entry);
	const content =
		typeof message.content === "string"
			? message.content
			: (author === undefined ? message.content : saidParts(message.content, entry))
					.map((part) => (part.type === "text" ? part.text : "[image]"))
					.join("\n");
	if (author === undefined) return { entry: id, at, from: "note", text: cut(content) };
	const from = author.kind === "person" || author.kind === "plugin" ? author.kind : "session";
	const line = { entry: id, at, from, name: author.name.slice(0, 200), text: cut(content) } as const;
	return author.kind === "person" ? { ...line, person: author.person } : line;
}

const cut = (text: string) => (text.length <= ENTRY_MAX ? text : `${text.slice(0, ENTRY_MAX)}\n[cut here]`);

/** A person's message that tags captains, each with the name it has there. */
export type Tagging = Quoted & { readonly person: PersonId; readonly captains: ReadonlyMap<WorkspaceId, string> };

/** Entry `entry` as such a message; `undefined` for any other: what an agent writes tags nobody. */
export function tagsIn(entry: EntryRecord): Tagging | undefined {
	const captains = new Map<WorkspaceId, string>();
	for (const { type, subject, label } of ChatEntry.is(entry) ? entry.data.mentions : inputMentions(entry))
		if (type === CaptainMention.name && checkValue(CaptainMention.subject, subject) === undefined)
			// Cast: checked just now.
			captains.set((subject as { captain: WorkspaceId }).captain, label);
	const line = captains.size === 0 ? undefined : lineOf(entry);
	return line?.person === undefined ? undefined : { ...line, person: line.person, captains };
}

/** The person who wrote entry `entry` to the captain, with their words alone: nothing a page, a document or a chat added. */
export function wroteIn(entry: EntryRecord): { readonly person: PersonId; readonly text: string } | undefined {
	if (ChatEntry.is(entry) || drawnInput(entry) !== undefined) return undefined;
	const line = lineOf(entry);
	return line?.person === undefined ? undefined : { person: line.person, text: line.text };
}

/** Whether `text` ends with a question: its asker waits for an answer. */
export function asks(text: string): boolean {
	return /[?？][\s*_`"'”’»)\]]*$/.test(text);
}
