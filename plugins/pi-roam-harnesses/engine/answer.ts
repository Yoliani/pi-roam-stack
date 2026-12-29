// One assistant message of a harness, streamed as pi-ai's.

import {
	type AssistantMessage,
	createAssistantMessageEventStream,
	isRetryableAssistantError,
	uuidv7,
} from "@earendil-works/pi-roam/v1/worker";
import type { HarnessId } from "../harnesses.ts";
import { STEP_TOOL } from "./contract.ts";
import { OWN_KIND } from "./own.ts";
import type { Step } from "./turn.ts";

/** The longest title a step's line gets. */
const TITLE_MAX = 300;

/** A step's words. OpenCode names a change by its tool alone ("write"): its file tells which. */
function titleOf(title: string, file: string): string {
	const name = file.slice(file.lastIndexOf("/") + 1);
	return (name === "" || /[\s/]/.test(title) ? title : `${title} ${name}`).slice(0, TITLE_MAX);
}

export class Answer {
	readonly stream = createAssistantMessageEventStream();
	readonly #message: AssistantMessage;
	#isApart = false;

	constructor(model: { readonly id: string; readonly api: string; readonly provider: string }) {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
		this.#message = {
			role: "assistant",
			content: [],
			api: model.api,
			provider: model.provider,
			model: model.id,
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost },
			stopReason: "pending",
			timestamp: Date.now(),
		};
	}

	start(): void {
		this.stream.push({ type: "start", partial: this.#message });
	}

	said(kind: "text" | "thought", delta: string): void {
		const partial = this.#message;
		const type = kind === "text" ? "text" : "thinking";
		if (this.#isApart && type === "text") {
			this.#isApart = false;
			const last = partial.content.at(-1);
			if (last?.type === "text" && last.text !== "") delta = `\n\n${delta.trimStart()}`;
		}
		if (partial.content.at(-1)?.type !== type) {
			this.#endBlock();
			partial.content.push(type === "text" ? { type, text: "" } : { type, thinking: "" });
			this.stream.push({ type: `${type}_start`, contentIndex: partial.content.length - 1, partial });
		}
		const block = partial.content.at(-1)!;
		if (block.type === "text") block.text += delta;
		else if (block.type === "thinking") block.thinking += delta;
		this.stream.push({ type: `${type}_delta`, contentIndex: partial.content.length - 1, delta, partial });
	}

	/** What it says next is a paragraph of its own. */
	apart(): void {
		this.#isApart = true;
	}

	/** A sentence of ours, as a paragraph of its own. */
	note(text: string): void {
		this.said("text", this.#message.content.at(-1)?.type === "text" ? `\n\n${text}` : text);
	}

	/** What is used of the harness's context by now, and what it cost since the last answer, in dollars. */
	used(context: number, cost: number): void {
		const { usage } = this.#message;
		usage.totalTokens = context;
		usage.cost.total = cost;
	}

	/** Ends with calls of the step tool, one for each of `steps`. */
	steps(steps: readonly Step[], harness: HarnessId): void {
		this.#endBlock();
		const partial = this.#message;
		for (const { key, title, kind, file } of steps) {
			const args = {
				step: key,
				harness,
				title: kind === OWN_KIND ? title.slice(0, TITLE_MAX) : titleOf(title, file),
				kind,
				file,
			};
			const toolCall = { type: "toolCall" as const, id: `step_${uuidv7()}`, name: STEP_TOOL, arguments: args };
			const contentIndex = partial.content.push(toolCall) - 1;
			this.stream.push({ type: "toolcall_start", contentIndex, partial });
			this.stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(args), partial });
			this.stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
		}
		this.#end("toolUse");
	}

	/** Ends with a call of a tool of Pi's own, which Pi checks and runs as any agent's. */
	call(id: string, name: string, args: { readonly code: string }): void {
		this.#endBlock();
		const partial = this.#message;
		const toolCall = { type: "toolCall" as const, id, name, arguments: { ...args } };
		const contentIndex = partial.content.push(toolCall) - 1;
		this.stream.push({ type: "toolcall_start", contentIndex, partial });
		this.stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(args), partial });
		this.stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
		this.#end("toolUse");
	}

	done(reason: "stop" | "length"): void {
		this.#endBlock();
		this.#end(reason);
	}

	/** Ends as failed because of `why`; `again`: Pi may ask once more by itself, which it never does otherwise. */
	failed(isStopped: boolean, why: string, again = false): void {
		const message = this.#message;
		message.stopReason = isStopped ? "aborted" : "error";
		message.errorMessage = why;
		// Pi repeats a request whose error reads like a passing one. This one may have changed files already.
		if (!isStopped && !again && isRetryableAssistantError(message))
			message.errorMessage =
				"The harness stopped with an error of its own service. Look at what it did, then send again.";
		this.stream.push({ type: "error", reason: message.stopReason, error: message });
		this.stream.end();
	}

	#end(reason: "stop" | "length" | "toolUse"): void {
		this.#message.stopReason = reason;
		this.stream.push({ type: "done", reason, message: this.#message });
		this.stream.end();
	}

	#endBlock(): void {
		const partial = this.#message;
		const contentIndex = partial.content.length - 1;
		const block = partial.content[contentIndex];
		if (block?.type === "text") this.stream.push({ type: "text_end", contentIndex, content: block.text, partial });
		else if (block?.type === "thinking")
			this.stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial });
	}
}
