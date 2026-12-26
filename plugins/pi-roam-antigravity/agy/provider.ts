// Antigravity as a model provider on a session's worker: each of Pi's conversations has an `AntigravitySession`, and a
// request is a piece of its turn (`session.ts`) as pi-ai's assistant message.

import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	createProvider,
	getCurrentSystemPrompt,
	getCurrentTools,
	getInitialSystemMessage,
	getSystemMessageText,
	type Model,
	type Provider,
	registerSessionResourceCleanup,
	type SimpleStreamOptions,
	type TranscriptContext,
	uuidv7,
} from "@earendil-works/pi-roam/v1/worker";
import { ANTIGRAVITY_PROVIDER } from "../contract.ts";
import { explained } from "./acp.ts";
import type { BridgeCall } from "./bridge.ts";
import { AntigravitySession, type Tokens } from "./session.ts";
import { aside, continued, conversation, instructions, resultOf, retold, since } from "./transcript.ts";

/** How long calls made together may take to come. */
const TOGETHER_MS = 60;

/** The sessions by Pi's conversation, then by its first system message (a compaction asks beside the conversation). */
const sessions = new Map<string, Map<string, AntigravitySession>>();

const stopCleanup = registerSessionResourceCleanup((sessionId) => {
	if (sessionId !== undefined) for (const session of [...(sessions.get(sessionId)?.values() ?? [])]) session.close();
	else closeSessions();
});

function closeSessions(): void {
	for (const own of [...sessions.values()]) for (const session of [...own.values()]) session.close();
}

/** Ends every session with the plugin's code: a reload's new code starts its own. */
export function endProvider(): void {
	stopCleanup();
	closeSessions();
}

export function antigravityProvider(): Provider {
	return createProvider({
		id: ANTIGRAVITY_PROVIDER,
		name: "Antigravity",
		baseUrl: "process://agy",
		auth: {
			apiKey: {
				name: "Antigravity login",
				resolve: async () => ({ auth: { apiKey: "external-process" }, source: "Antigravity CLI" }),
			},
		},
		// The server lists them.
		models: [],
		api: { stream: streamAntigravity, streamSimple: streamAntigravity },
	});
}

export function streamAntigravity(
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
): AssistantMessageEventStream {
	const stream = createAssistantMessageEventStream();
	const out = new Answer(model, stream);
	// What fails before the turn (its scratch folder can't be made) ends the answer too: nobody else would.
	answer(out, model, context, options).catch((error: unknown) =>
		out.failed(options?.signal?.aborted === true, explained(error)),
	);
	return stream;
}

async function answer(
	out: Answer,
	model: Model<Api>,
	context: TranscriptContext,
	options: SimpleStreamOptions | undefined,
): Promise<void> {
	const signal = options?.signal;
	const tools = getCurrentTools(context.messages);
	const conversationId = options?.sessionId;
	// Asked once, beside the conversation: nothing goes on from it.
	const single =
		conversationId === undefined ||
		options?.disableContinuation === true ||
		(options?.cacheRetention === "none" && tools.length === 0);
	const initial = getInitialSystemMessage(context.messages);
	const messages = conversation(context.messages);
	const results = new Map(
		messages.flatMap((one) => (one.role === "toolResult" ? [[one.toolCallId, resultOf(one)] as const] : [])),
	);
	const find = () =>
		single
			? new AntigravitySession(() => {})
			: sessionOf(conversationId, initial === undefined ? "" : getSystemMessageText(initial));
	let session = find();
	// Its open calls aren't this request's (the turn was edited away): that turn is over.
	if (session.waiting.length > 0 && !session.waiting.some((id) => results.has(id))) {
		session.close();
		session = find();
	}
	// Stopped while `agy` starts too.
	const abort = () => session.close();
	try {
		signal?.throwIfAborted();
		signal?.addEventListener("abort", abort, { once: true });
		out.start();
		const news = session.last === "" ? undefined : since(messages, session.last);
		if (session.running) {
			// What came with the results goes with the last of them: a prompt now would end the open calls.
			const note = aside(news ?? []);
			const last = session.waiting.findLast((id) => results.has(id));
			if (note !== "" && last !== undefined) {
				const { content, isError } = results.get(last)!;
				results.set(last, { content: [...content, { type: "text", text: note }], isError });
			}
			session.resume(results);
		} else {
			// Text runs at about four characters a token; half the window leaves room for the work.
			const prompt =
				news === undefined || news.length === 0 ? retold(messages, model.contextWindow * 2) : continued(news);
			await session.start(prompt, {
				model: model.id,
				level: options?.reasoning,
				tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
				instructions: instructions(getCurrentSystemPrompt(context.messages)),
			});
		}
		for (;;) {
			const event = await session.next(signal);
			signal?.throwIfAborted();
			if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
			else if (event.kind === "usage") out.used(event.tokens);
			else if (event.kind === "failed") throw event.error;
			else {
				if (event.kind === "call") out.calls([event.call, ...(await session.moreCalls(TOGETHER_MS))]);
				signal?.throwIfAborted();
				session.last = out.id;
				if (single) session.close();
				else session.rest();
				return out.done(event.kind === "call" ? "toolUse" : event.reason === "max_tokens" ? "length" : "stop");
			}
		}
	} catch (error) {
		// Its session may hold half a turn Pi doesn't: the next request starts another.
		session.close();
		out.failed(signal?.aborted === true, explained(error));
	} finally {
		signal?.removeEventListener("abort", abort);
	}
}

function sessionOf(conversationId: string, system: string): AntigravitySession {
	const own = sessions.get(conversationId) ?? new Map<string, AntigravitySession>();
	sessions.set(conversationId, own);
	const found = own.get(system);
	if (found !== undefined) return found;
	const made: AntigravitySession = new AntigravitySession(() => {
		if (own.get(system) === made) own.delete(system);
		if (own.size === 0 && sessions.get(conversationId) === own) sessions.delete(conversationId);
	});
	own.set(system, made);
	return made;
}

/** One assistant message, streamed. */
class Answer {
	readonly id = `agy_${uuidv7()}`;
	readonly #stream: AssistantMessageEventStream;
	readonly #message: AssistantMessage;

	constructor(model: Model<Api>, stream: AssistantMessageEventStream) {
		this.#stream = stream;
		this.#message = {
			role: "assistant",
			content: [],
			api: model.api,
			provider: model.provider,
			model: model.id,
			responseId: this.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "pending",
			timestamp: Date.now(),
		};
	}

	start(): void {
		this.#stream.push({ type: "start", partial: this.#message });
	}

	said(kind: "text" | "thought", delta: string): void {
		const partial = this.#message;
		const type = kind === "text" ? "text" : "thinking";
		if (partial.content.at(-1)?.type !== type) {
			this.#endBlock();
			partial.content.push(type === "text" ? { type, text: "" } : { type, thinking: "" });
			this.#stream.push({ type: `${type}_start`, contentIndex: partial.content.length - 1, partial });
		}
		const block = partial.content.at(-1)!;
		if (block.type === "text") block.text += delta;
		else if (block.type === "thinking") block.thinking += delta;
		this.#stream.push({ type: `${type}_delta`, contentIndex: partial.content.length - 1, delta, partial });
	}

	/** The last model call's tokens: what the conversation takes of the window now. */
	used({ input, output, cached, thought }: Tokens): void {
		const totalTokens = input + output + cached;
		Object.assign(this.#message.usage, { input, output, cacheRead: cached, reasoning: thought, totalTokens });
	}

	calls(calls: readonly BridgeCall[]): void {
		this.#endBlock();
		const partial = this.#message;
		for (const { id, name, arguments: args } of calls) {
			// Parsed from JSON.
			const toolCall = { type: "toolCall" as const, id, name, arguments: args as never };
			const contentIndex = partial.content.push(toolCall) - 1;
			this.#stream.push({ type: "toolcall_start", contentIndex, partial });
			this.#stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(args), partial });
			this.#stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
		}
	}

	done(reason: "stop" | "length" | "toolUse"): void {
		if (reason !== "toolUse") this.#endBlock();
		this.#message.stopReason = reason;
		this.#stream.push({ type: "done", reason, message: this.#message });
		this.#stream.end();
	}

	failed(aborted: boolean, why: string): void {
		const reason = aborted ? "aborted" : "error";
		this.#message.stopReason = reason;
		this.#message.errorMessage = why;
		this.#stream.push({ type: "error", reason, error: this.#message });
		this.#stream.end();
	}

	#endBlock(): void {
		const partial = this.#message;
		const contentIndex = partial.content.length - 1;
		const block = partial.content[contentIndex];
		if (block?.type === "text") this.#stream.push({ type: "text_end", contentIndex, content: block.text, partial });
		else if (block?.type === "thinking")
			this.#stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial });
	}
}
