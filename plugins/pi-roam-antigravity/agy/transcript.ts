// Pi's transcript as Antigravity gets it. Its session remembers what it saw, so a request sends only what came after
// its own last answer; a session that starts late gets the conversation so far as text.

import {
	type AssistantMessage,
	contentText,
	getInitialSystemMessage,
	type Message,
	renderSystemMessageUpdate,
	type ToolResultMessage,
	type TranscriptContext,
} from "@earendil-works/pi-roam/v1/worker";
import type { Json } from "./acp.ts";
import { type BridgeResult, SERVER } from "./bridge.ts";

type Messages = TranscriptContext["messages"];

/** The longest tool result in a retold conversation. */
const RETOLD_RESULT_MAX = 20_000;

/** What Antigravity is told besides its own prompt: where it works, then Pi's whole system prompt. */
export function instructions(system: string): string {
	return [
		"You are running inside Pi Roam, which shows your work to the user and runs your tools.",
		`The user's project and machine are reachable only through the tools of the MCP server "${SERVER}" (named ` +
			`mcp_${SERVER}_...). Use them for every file, command and project task. Your own file and command tools see an ` +
			"empty scratch folder, not the project, and are refused outside it; don't mention that folder. Your own web " +
			"search works.",
		"Pi Roam's instructions for this session follow. Where they name a tool, it is one of those MCP tools.",
		`<pi_instructions>\n${system}\n</pi_instructions>`,
	].join("\n\n");
}

/** The messages after the leading system message. */
export function conversation(messages: Messages): Message[] {
	const initial = getInitialSystemMessage(messages);
	return initial === undefined ? [...messages] : messages.slice(1);
}

/** The messages that came after answer `responseId`; `undefined`: it isn't there (edited, branched, compacted). */
export function since(messages: readonly Message[], responseId: string): Message[] | undefined {
	const at = messages.findLastIndex((one) => one.role === "assistant" && one.responseId === responseId);
	return at < 0 ? undefined : messages.slice(at + 1);
}

/** `news` as a prompt in a session that saw everything before it. */
export function continued(news: readonly Message[]): Json[] {
	// Another model answered meanwhile: told as what it is.
	if (news.some(({ role }) => role === "assistant" || role === "toolResult")) return retold(news, Infinity);
	return blocks(news);
}

/**
 * `messages` as the first prompt of a session: what the user said last as said, all before it retold as text, the
 * oldest left out past `max` characters.
 */
export function retold(messages: readonly Message[], max: number): Json[] {
	const last = messages.findLastIndex(({ role }) => role === "assistant" || role === "toolResult") + 1;
	const before: string[] = [];
	let room = max;
	for (const message of messages.slice(0, last).toReversed()) {
		const text = told(message);
		room -= text.length;
		if (room < 0) {
			before.unshift("[Earlier messages left out]");
			break;
		}
		if (text !== "") before.unshift(text);
	}
	const said = blocks(messages.slice(last));
	if (before.length === 0) return said;
	const history = `The conversation so far, for you to continue:\n<conversation>\n${before.join("\n\n")}\n</conversation>`;
	return [
		{ type: "text", text: history },
		...(said.length > 0 ? said : [{ type: "text", text: "Continue from where it stopped." }]),
	];
}

/** What came with the tool results while the turn was open (the user wrote, Pi's instructions changed), as text. */
export function aside(news: readonly Message[]): string {
	return blocks(news.filter(({ role }) => role !== "toolResult"))
		.map(({ text }) => text)
		.filter((text) => typeof text === "string")
		.map((text) => `<message_from_the_user_or_pi>\n${text}\n</message_from_the_user_or_pi>`)
		.join("\n");
}

export function resultOf({ content, isError }: ToolResultMessage): BridgeResult {
	const blocks = content.map((one) =>
		one.type === "text"
			? { type: one.type, text: one.text }
			: { type: one.type, data: one.data, mimeType: one.mimeType },
	);
	return { content: blocks.length > 0 ? blocks : [{ type: "text", text: "(no output)" }], isError };
}

/** User and system messages as ACP's prompt blocks. */
function blocks(messages: readonly Message[]): Json[] {
	return messages.flatMap((message): Json[] => {
		if (message.role === "system") {
			const text = renderSystemMessageUpdate(message);
			return text === ""
				? []
				: [{ type: "text", text: `<pi_instructions_update>\n${text}\n</pi_instructions_update>` }];
		}
		if (message.role !== "user") return [];
		if (typeof message.content === "string") return [{ type: "text", text: message.content }];
		return message.content.map((one) =>
			one.type === "text"
				? { type: "text", text: one.text }
				: { type: "image", data: one.data, mimeType: one.mimeType },
		);
	});
}

function told(message: Message): string {
	switch (message.role) {
		case "system":
			return renderSystemMessageUpdate(message);
		case "user":
			return `[User]\n${contentText(message.content)}`;
		case "assistant":
			return toldAnswer(message);
		case "toolResult": {
			const text = contentText(message.content);
			const cut = text.length > RETOLD_RESULT_MAX ? `${text.slice(0, RETOLD_RESULT_MAX)}\n[cut]` : text;
			return `[Result of ${message.toolName}${message.isError ? ", failed" : ""}]\n${cut}`;
		}
	}
}

function toldAnswer({ content }: AssistantMessage): string {
	return content
		.flatMap((block) => {
			if (block.type === "text") return block.text.trim() === "" ? [] : [`[Assistant]\n${block.text}`];
			return block.type === "toolCall"
				? [`[Assistant called ${block.name}]\n${JSON.stringify(block.arguments)}`]
				: [];
		})
		.join("\n\n");
}
