// A session's titles on its worker: the one Pi's first message name is replaced with, and one from the recent messages
// when a person asks.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Reference,
	reportError,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
	AgentDoc,
	type Conversation,
	createModels,
	defineDoc,
	type EntryRecord,
	type Models,
	recordUsage,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { request, type Sources, type Writer, writer } from "./ask.ts";
import { choices } from "./choose.ts";
import { TitleNames, type TitleSettings, type Written } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";
import { cleanTitle, firstRequest, piName, recentRequest, type Turn } from "./text.ts";

/** Where the first title of the main conversation stands, kept in the session's store so a restart goes on. */
export const TitleState = defineDoc<{ status: "none" | "pending" | "done"; attempts: number }>({
	kind: titlesPlugin.id("state"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ status: "none", attempts: 0 }),
	checkpointWhen: () => true,
});

/** A request and one more. */
const ATTEMPTS = 2;
const AGAIN_MS = 2_000;
/** How many of the newest entries a new title reads. */
const RECENT_ENTRIES = 40;

/** What the worker knows now; `settings` is `undefined` while Chat titles don't apply here. */
export type Now = {
	readonly harness: () => Promise<OpenHarness>;
	readonly settings: () => TitleSettings | undefined;
	readonly sources: () => Omit<Sources, "models">;
	/** The worker's host, to reach the server's objects. */
	readonly host: Sources["host"];
	/** The main conversation, once the session's settings are known. */
	readonly main: () => ConversationKey | undefined;
	readonly session: SessionId;
};

export class TitleWriter {
	readonly #now: Now;
	readonly #busy: (delta: number) => void;
	/** The models the harness asks, known from its first request on; before it, none of them. */
	#models: Models = createModels();
	/** Conversations whose first title is being written. */
	readonly #writing = new Set<ConversationKey>();

	constructor(now: Now, busy: (delta: number) => void) {
		this.#now = now;
		this.#busy = busy;
	}

	know(models: Models): void {
		this.#models = models;
	}

	/** Writes `conversation`'s first title: `fresh` from its first run, else only one a stopped worker left pending. */
	first(conversation: ConversationKey, fresh: boolean): void {
		if (this.#writing.has(conversation) || this.#now.settings()?.on !== true) return;
		this.#writing.add(conversation);
		this.#busy(1);
		// The run doesn't wait for it.
		void this.#first(conversation, fresh, BACKGROUND_CONTEXT)
			.catch((error: unknown) => reportError("chat titles: no title", error, BACKGROUND_CONTEXT))
			.finally(() => {
				this.#writing.delete(conversation);
				this.#busy(-1);
			});
	}

	async #first(key: ConversationKey, fresh: boolean, ctx: Context): Promise<void> {
		const harness = await this.#now.harness();
		const id = conversationId(key);
		const update = <T>(act: (state: { status: "none" | "pending" | "done"; attempts: number }) => T) =>
			harness.durable.commit(async (tx) => act(await tx.doc(TitleState, id)), ctx);
		// Opening an older chat writes nothing.
		if (!fresh && (await harness.durable.snapshot(TitleState, id, ctx))?.status !== "pending") return;
		const pending = await update((state) => {
			if (state.status === "none" && fresh) state.status = "pending";
			return state.status === "pending";
		});
		if (!pending) return;
		const said = await firstSaid((await harness.durable.conversation(id, ctx))!, ctx);
		const from = piName(said);
		const done = () =>
			update((state) => {
				state.status = "done";
			});
		// Nothing said, or a name someone gave (a captain's crew, an agent's session, a rename): no model is asked.
		if (from === "" || !(await this.#names((names, context) => names.carries!({ name: from }, context), ctx)))
			return void (await done());
		for (;;) {
			// Read again each time: switched off, or out of tries, it ends here.
			if (this.#now.settings()?.on !== true) break;
			const attempt = await update((state) => (state.attempts < ATTEMPTS ? ++state.attempts : undefined));
			if (attempt === undefined) break;
			try {
				const asked = await this.#ask(harness, key, firstRequest(said), ctx);
				// No model to ask: Pi's name stays.
				if (asked === "model" || asked === "off") break;
				if (asked !== "failed" && asked !== "empty") {
					await this.#names((names, context) => names.rename!({ from, to: asked.title }, context), ctx);
					break;
				}
			} catch (error) {
				reportError("chat titles: the request failed", error, ctx);
			}
			if (attempt >= ATTEMPTS) break;
			await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
		}
		await done();
	}

	/** A title from the recent messages of the main conversation, for a person who asked. */
	async write(ctx: Context): Promise<Written> {
		const harness = await this.#now.harness();
		await harness.ready(ctx);
		const conversation = this.#now.main();
		if (this.#now.settings()?.on !== true || conversation === undefined) return { none: "off" };
		const turns = await recentTurns((await harness.durable.conversation(conversationId(conversation), ctx))!, ctx);
		if (turns.length === 0) return { none: "empty" };
		try {
			const asked = await this.#ask(harness, conversation, recentRequest(turns), ctx);
			return typeof asked === "string" ? { none: asked } : asked;
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("chat titles: the request failed", error, ctx);
			return { none: "failed" };
		}
	}

	async #ask(
		harness: OpenHarness,
		key: ConversationKey,
		content: string,
		ctx: Context,
	): Promise<{ readonly title: string } | "off" | "model" | "failed" | "empty"> {
		const settings = this.#now.settings();
		if (settings?.on !== true) return "off";
		const id = conversationId(key);
		const chat = (await harness.durable.snapshot(AgentDoc, id, ctx))?.model;
		const sources = { ...this.#now.sources(), models: this.#models };
		const found: Writer | undefined = await writer(
			choices(settings.model, chat && { provider: chat.provider, model: chat.modelId }, sources.providers),
			sources,
			ctx,
		);
		if (found === undefined) return "model";
		const { text, usage } = await request(found, content, ctx);
		const { provider, model } = found.choice;
		await harness.durable.commit((tx) => recordUsage(tx, id, "models", `${provider}/${model}`, usage), ctx);
		if (text === undefined) return "failed";
		const title = cleanTitle(text);
		return title === undefined ? "empty" : { title };
	}

	/** Calls the session's names on the server. */
	#names<T>(act: (names: Reference<typeof TitleNames>, context: Context) => Promise<T>, ctx: Context): Promise<T> {
		return this.#now.host.root(
			async (context) => act(await context.get(TitleNames, { session: this.#now.session }), context),
			ctx,
		);
	}
}

/** The said text of the conversation's first input: its words, without attachments or what mentions add. */
async function firstSaid(conversation: Conversation, ctx: Context): Promise<string> {
	const page = await conversation.entries({ order: "ascending" }, 20, undefined, ctx);
	const first = page.items.find((entry) => inputAuthor(entry) !== undefined);
	return first === undefined ? "" : saidOf(first);
}

/** What people and the agent said lately, oldest first: no tool calls, results, thinking or attachments. */
async function recentTurns(conversation: Conversation, ctx: Context): Promise<Turn[]> {
	const page = await conversation.entries({ order: "descending" }, RECENT_ENTRIES, undefined, ctx);
	return [...page.items].reverse().flatMap((entry): Turn[] => {
		if (inputAuthor(entry) !== undefined) {
			const text = saidOf(entry);
			return text.trim() === "" ? [] : [{ role: "user", text }];
		}
		const message = entry.model?.[0];
		if (message?.role !== "assistant") return [];
		const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
		return text.trim() === "" ? [] : [{ role: "assistant", text }];
	});
}

function saidOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return "";
	return saidParts<{ readonly type: string; readonly text?: string }>(content, entry)[0]?.text ?? "";
}
