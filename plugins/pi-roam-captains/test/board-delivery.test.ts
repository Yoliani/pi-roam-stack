// How posts reach a crew session, on Durable itself with a scripted model and no server: each once and behind the round's
// results, whatever is stopped, fails or restarts; no run begins or grows by it; and nothing is asked without a board.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type Conversation,
	createModels,
	createRegistry,
	defineExtension,
	defineTask,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
	GenerationTask,
	Harness,
	hook,
	hookTask,
	MemoryStorage,
	type Message,
} from "@earendil-works/pi-roam/v1/worker";
import { BoardDoc, boardHooks, deliveryTask } from "../board-worker.ts";
import type { CrewId, Delivery, Got } from "../contract.ts";

const CREW = "crew" as CrewId;
const LAST = 2;
/** All that is said on this board: two posts. */
const everything = (got: Got): Delivery => {
	const news = [1, 2]
		.filter((seq) => seq > (got.read?.upTo ?? 0))
		.map((seq) => ({
			...{ seq, session: ids.session("ana"), name: "Ana", kind: "note" as const, text: `POST-${seq}` },
			...{ files: [], to: [], at: ids.epochMs(1), mine: false, overlaps: [] },
		}));
	return { news, read: { upTo: LAST, ahead: [] }, left: 0, old: 0 };
};

type Options = {
	readonly ask?: (got: Got, context: Context) => Promise<Delivery | null>;
	/** What else the round waits for, once the board has been read. */
	readonly hold?: (context: Context) => Promise<void>;
	readonly cap?: number;
	readonly api?: string;
	readonly maxTurns?: number;
};

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;
const answer = (text: string) => fauxAssistantMessage(text);
const call = (...names: string[]) =>
	fauxAssistantMessage(
		names.map((name) => fauxToolCall(name, {})),
		{ stopReason: "toolUse" },
	);

/** A store that outlives the process that closes it. */
const lasting = () => Object.assign(new MemoryStorage(), { close: async () => {} });

async function open(script: ReturnType<typeof answer>[], options: Options = {}, storage = lasting()) {
	const { ask = async (got) => everything(got), hold, cap = 100, api, maxTurns } = options;
	const requests: Message[][] = [];
	let asked = 0;
	const told: unknown[] = [];
	const faux = fauxProvider({ models: [{ id: "m" }], ...(api === undefined ? {} : { api }) });
	faux.setResponses(
		script.map((message) => (request: { readonly messages: readonly Message[] }) => {
			requests.push(structuredClone([...request.messages]));
			return message;
		}),
	);
	const models = createModels();
	models.setProvider(faux.provider);
	const task = deliveryTask((_crew, got, ctx) => {
		asked++;
		return ask(got, ctx);
	});
	const Hold = defineTask<null, { phase: "wait" }, null>({
		name: "test.hold",
		version: 1,
		initial: () => ({ phase: "wait" }),
		phases: {
			wait: async (_task, runtime, ctx) => {
				await hold?.(ctx);
				return runtime.commit(() => DONE, ctx);
			},
		},
		abort: (_task, runtime, ctx) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
	});
	const tool = (name: string, execute: () => Promise<object>) => ({
		...{ name, description: name, parameters: { type: "object", properties: {} } as never },
		execute: execute as never,
	});
	const text = (words: string) => [{ type: "text", text: words }];
	const registry = createRegistry();
	registry.install(
		defineExtension({
			name: "test",
			tasks: [task, Hold],
			tools: [
				tool("fine", async () => ({ output: text("fine") })),
				tool("bad", async () => {
					throw new Error("broke");
				}),
				tool("end", async () => ({ output: text("over"), control: { terminate: true } })),
			],
			hooks: [
				...boardHooks(
					{ crew: CREW, main: () => conversationKey(1 as never), board: () => ({ cap, seq: LAST }) },
					task,
					async (_crew, got) => void told.push(got),
				),
				...(hold === undefined
					? []
					: [hook(GenerationTask, { afterTools: () => ({ tasks: [hookTask(Hold, null)] }) })]),
			],
		}),
	);
	const harness = await Harness.open(storage, { models, registry }, context);
	const model = faux.getModel();
	const agent = {
		model: { provider: model.provider, modelId: model.id },
		...(maxTurns === undefined ? {} : { maxTurns }),
	};
	const chat = await harness.root(context, { agent });
	const go = async (words: string) =>
		(await (await chat.submit({ type: "input", content: words }, context)).wait(context)).status;
	return { harness, chat, go, requests, told, asked: () => asked, storage };
}

const textOf = ({ content }: Message) =>
	typeof content === "string" ? content : content.map((part) => ("text" in part ? part.text : "")).join("");
const times = (messages: readonly Message[] | undefined, words: string) =>
	(messages ?? []).filter((message) => textOf(message).includes(words)).length;
const once = (messages: readonly Message[] | undefined) =>
	assert.deepEqual([times(messages, "POST-1"), times(messages, "POST-2")], [1, 1]);
const never = (ctx: Context) =>
	new Promise<never>((_done, fail) =>
		ctx.abortSignal!.addEventListener("abort", () => fail(ctx.abortSignal!.reason), { once: true }),
	);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** How far the session read, as stored. */
const upTo = (chat: Conversation) =>
	chat.commit(async (tx) => (await tx.doc(BoardDoc, chat.id)).read?.upTo ?? 0, context);
/** A promise with what fulfils it. */
function signal() {
	let give = () => {};
	const given = new Promise<void>((done) => {
		give = done;
	});
	return { given, give };
}

it("puts posts behind the round's results, also of a call that failed, and leaves all before them as it was", async () => {
	const { harness, go, requests, asked, told } = await open([call("fine", "bad"), call("fine"), answer("done")]);
	assert.equal(await go("go"), "done");
	assert.deepEqual(
		requests[1]!.slice(-3).map(({ role }) => role),
		["toolResult", "toolResult", "user"],
	);
	assert.deepEqual(requests[2]!.slice(0, requests[1]!.length), requests[1], "the provider's cache holds");
	once(requests[2]);
	assert.equal(asked(), 1, "nothing new, nothing asked");
	// Said after the run answered, before its report.
	while (told.length === 0) await pause(10);
	assert.deepEqual((told.at(-1) as Got).read, { upTo: LAST, ahead: [] });
	assert.equal((told.at(-1) as Got).posts, 2);
	await harness.close(context);
});

it("starts no run and lengthens none in a round that ends its run", async () => {
	for (const [name, options] of [
		["end", {}],
		["fine", { maxTurns: 1 }],
	] as const) {
		const { harness, go, requests, chat } = await open([call(name), answer("next"), answer("more")], options);
		assert.equal(await go("go"), name === "end" ? "done" : "unanswered");
		await pause(200);
		assert.equal(requests.length, 1, "the model wasn't asked again");
		assert.equal(await upTo(chat), LAST);
		assert.equal(await go("again"), "done");
		assert.equal(requests.length, 2);
		once(requests[1]);
		await harness.close(context);
	}
});

it("comes in the next run when this one is stopped before or after it was put in, and wakes nobody meanwhile", async () => {
	for (const isBefore of [true, false]) {
		const reached = signal();
		let isFirst = true;
		const stay = async (ctx: Context) => {
			if (!isFirst) return;
			isFirst = false;
			if (!isBefore) while ((await upTo(box.chat!)) === 0) await pause(10);
			reached.give();
			await never(ctx);
		};
		const box: { chat?: Conversation } = {};
		const opened = await open(
			[call("fine"), call("fine"), answer("done")],
			isBefore
				? {
						ask: async (got, ctx) => {
							await stay(ctx);
							return everything(got);
						},
					}
				: { hold: stay },
		);
		box.chat = opened.chat;
		const run = opened.go("go");
		await reached.given;
		await opened.chat.abort(context);
		assert.equal(await run, "unanswered");
		assert.equal(await upTo(opened.chat), isBefore ? 0 : LAST);
		await pause(200);
		assert.equal(opened.requests.length, 1, "nothing began by itself");
		await opened.go("again");
		once(opened.requests.at(-1));
		await opened.harness.close(context);
	}
});

it("comes once when the process ends before or after it was put in", async () => {
	for (const isBefore of [true, false]) {
		const reached = signal();
		const box: { chat?: Conversation } = {};
		const stay = async (ctx: Context) => {
			if (!isBefore) while ((await upTo(box.chat!)) === 0) await pause(10);
			reached.give();
			await never(ctx);
		};
		const first = await open([call("fine")], isBefore ? { ask: (_got, ctx) => stay(ctx) as never } : { hold: stay });
		box.chat = first.chat;
		void first.go("go").catch(() => undefined);
		await reached.given;
		await first.harness.close(context);
		const second = await open(
			[answer("done"), call("fine"), answer("done")],
			isBefore ? {} : { hold: async () => {} },
			first.storage,
		);
		second.harness.resume();
		while (second.requests.length === 0) await pause(20);
		await second.go("again");
		once(second.requests.at(-1));
		await second.harness.close(context);
	}
});

it("asks and tells nothing without a board", async () => {
	const { harness, go, requests, asked, told } = await open([call("fine"), answer("done")], { cap: 0 });
	await go("go");
	assert.deepEqual([asked(), told, times(requests[1], "POST")], [0, [], 0]);
	await harness.close(context);
});

it("leaves a session alone in which a harness works, and says so", async () => {
	const { harness, go, requests, asked, told } = await open([call("fine"), answer("done")], { api: "agent-harness" });
	await go("go");
	assert.deepEqual([asked(), times(requests[1], "POST")], [0, 0]);
	assert.deepEqual(told, [{ read: null, posts: 0, characters: 0, apart: true }]);
	await harness.close(context);
});

// Last: a board that couldn't be reached is left alone for a while.
it("goes on without the board when it can't be read, and doesn't ask at each round", async () => {
	const { harness, go, requests, asked } = await open([call("fine"), call("fine"), answer("done")], {
		ask: async () => {
			throw new Error("the server is away");
		},
	});
	assert.equal(await go("go"), "done");
	assert.deepEqual([asked(), requests.length], [1, 3]);
	await harness.close(context);
});
