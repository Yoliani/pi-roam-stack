// What a harness is told of one of Pi's conversations: what is new since it was last told, by the time of each message.
// Failed and stopped answers aren't among a request's messages, so its own last answer can't mark the place.

import type { Message } from "@earendil-works/pi-roam/v1/worker";
import type { Json } from "../acp/acp.ts";
import { ENGINE_API, harnessIn } from "./contract.ts";

/** Told to a harness whose turn a restart cut: its own session still knows what it did. */
export const CUT =
	"Pi restarted while you worked on this, and your turn was cut off. Go on from where you stopped: look at what is " +
	"already done before you do anything again, then finish and answer.";

/** Told once to a harness that works for another agent. */
export const FOR_AN_AGENT =
	"Another agent gives you the task below and reads only your last message. So finish the task, then end with one " +
	"message that says what you did, what you found and what is open.";

const SENDER = /^<sender kind="([a-z]+)"/;

type User = Extract<Message, { role: "user" }>;

/** What a user message says, without Pi's block about who sent it. */
function saidIn({ content }: User): string {
	if (typeof content === "string") return content;
	return content.flatMap((part) => (part.type === "text" && !SENDER.test(part.text) ? [part.text] : [])).join("\n\n");
}

/** Whether a person wrote `message`. */
export function isByPerson({ content }: User): boolean {
	const [first] = typeof content === "string" ? [] : content;
	return first?.type === "text" && SENDER.exec(first.text)?.[1] === "person";
}

export type Told = {
	/** What was said before, retold; none when there is nothing it doesn't know. */
	readonly before: string;
	/** What to answer now. */
	readonly now: string;
	/** The pictures in what to answer now, as ACP gives them. */
	readonly pictures: readonly Json[];
	/** Whether another agent or a plugin wrote any of it. */
	readonly isForAgent: boolean;
};

/** What of `messages` came after `told` (0: all of it) and isn't of `harness` itself. */
export function toldOf(messages: readonly Message[], told: number, harness: string): Told {
	const since = messages.filter(
		(one) =>
			one.timestamp > told &&
			(one.role === "user" ||
				(one.role === "assistant" && (told === 0 || one.api !== ENGINE_API || harnessIn(one.model) !== harness))),
	);
	const last = since.findLastIndex(({ role }) => role !== "user");
	const now = since.slice(last + 1).filter((one) => one.role === "user");
	const before = since.slice(0, last + 1).flatMap((one) => {
		if (one.role === "user") return [`User: ${saidIn(one)}`];
		if (one.role !== "assistant") return [];
		const text = one.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		return text === "" ? [] : [`Assistant: ${text}`];
	});
	return {
		before: before.length === 0 ? "" : `What was said before you joined this conversation:\n${before.join("\n")}`,
		now: now.map(saidIn).join("\n\n"),
		pictures: now.flatMap(({ content }) =>
			typeof content === "string"
				? []
				: content.flatMap((part) =>
						part.type === "image" ? [{ type: "image", data: part.data, mimeType: part.mimeType }] : [],
					),
		),
		isForAgent: now.some((one) => !isByPerson(one)),
	};
}

/** Whether `messages` end in a message, not in the middle of an answer. */
export const endsInMessage = (messages: readonly Message[]): boolean =>
	messages.findLast(({ role }) => role !== "system")?.role === "user";
