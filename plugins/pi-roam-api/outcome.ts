// What became of a message sent with a key, read from the conversation's entries and live state. Pure, so it is tested
// without a Pi.

import { AssistantEntry, type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";
import { Sent, type SentData } from "./own.ts";

/**
 * A message's state. `queued`: it waits behind a run; `working`: the agent is at it; `answered`: with its words;
 * `failed` and `stopped`: its run ended without an answer; `ended`: its run is over and left no words.
 */
export type Outcome =
	| { readonly state: "queued" | "working" | "stopped" | "ended" }
	| { readonly state: "answered"; readonly answer: string; readonly at: EpochMs }
	| { readonly state: "failed"; readonly reason: string };

/** Whether nothing more comes for the message. */
export const isOver = ({ state }: Outcome): boolean => state !== "queued" && state !== "working";

/** The id of the message `entry` is, for one sent with a key. */
export function messageOf(entry: { readonly kind: string; readonly data?: unknown }): string | undefined {
	if (entry.kind !== Sent.kind) return undefined;
	// Cast: only `send.ts` places entries of this kind, always with `SentData`.
	return (drawnInput(entry)?.data as SentData | undefined)?.message;
}

/** The outcome of a message placed right before `after` (the entries since, oldest first), by the live state now. */
export function outcomeOf(after: readonly EntryRecord[], live: LiveState | undefined): Outcome {
	let broken: Outcome | undefined;
	for (const entry of after) {
		// A run that broke before somebody else's next message: what answers that one doesn't answer this one.
		if (broken !== undefined && inputAuthor(entry) !== undefined) return broken;
		const said = wordsOf(entry);
		if (said === undefined) continue;
		if (said.stop === "stop") {
			if (said.text !== "") return { state: "answered", answer: said.text, at: said.at };
			broken = { state: "ended" };
		} else if (said.stop === "aborted") broken = { state: "stopped" };
		else if (said.stop === "error") broken = { state: "failed", reason: "model_error" };
		else broken = undefined;
	}
	if (live?.run !== undefined) return { state: "working" };
	const reason = live?.runFailure?.reason;
	if (reason === undefined) return broken ?? { state: "ended" };
	return reason === "aborted" ? { state: "stopped" } : { state: "failed", reason };
}

/** An assistant message's words, why it stopped, its tools by name and when it was written. */
function wordsOf(entry: EntryRecord) {
	const message = AssistantEntry.is(entry) ? entry.model?.[0] : undefined;
	if (message?.role !== "assistant") return undefined;
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	const tools = message.content.flatMap((part) => (part.type === "toolCall" ? [part.name] : []));
	return { text: text.trim() === "" ? "" : text, tools, stop: message.stopReason, at: epochOf(message.timestamp) };
}

/** An entry of the transcript as the API gives it. */
export type Line =
	| { readonly id: number; readonly from: string; readonly name: string; readonly text: string; readonly at: number }
	| {
			readonly id: number;
			readonly from: "agent";
			readonly text: string;
			readonly tools: string[];
			readonly final: boolean;
			readonly at: number;
	  };

/**
 * `entry` as a line; `undefined` for one the API leaves out: a tool's result, a system entry. `limited`: for a key
 * limited to projects, which isn't told the name of another session that wrote here: it may be beyond them.
 */
export function lineOf(entry: EntryRecord, limited: boolean): Line | undefined {
	const id = Number(entry.id);
	const said = wordsOf(entry);
	if (said !== undefined) {
		const { text, tools, stop, at } = said;
		if (text === "" && tools.length === 0) return undefined;
		return { id, from: "agent", text, tools, final: stop === "stop" && text !== "", at };
	}
	const author = inputAuthor(entry);
	const message = entry.model?.[0];
	if (author === undefined || message?.role !== "user") return undefined;
	const parts = typeof message.content === "string" ? [] : saidParts(message.content, entry);
	const text = parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	// Cast: as in `messageOf`.
	const sent = entry.kind === Sent.kind ? (drawnInput(entry)?.data as SentData | undefined) : undefined;
	const name = author.kind === "agent" && limited ? "" : (sent?.person ?? author.name);
	return { id, from: FROM[author.kind], name, text, at: epochOf(message.timestamp) };
}

/** Who said a line, in the API's words: another session's agent is told apart from the session's own. */
const FROM = {
	person: "person",
	agent: "other_session",
	subagent: "subagent",
	conversation: "subagent",
	plugin: "plugin",
} as const;
