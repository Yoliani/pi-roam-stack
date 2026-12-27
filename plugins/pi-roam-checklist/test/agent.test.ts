// The agent's side on a real server with a scripted model: its tools, what it is told, and what it still knows after a
// restart, a compaction and a handoff.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, type Message } from "@earendil-works/pi-roam/v1/worker";
import { type Book, endList, removeStep, rewordStep } from "../book.ts";
import { BookDoc } from "../book-doc.ts";
import { CHANGE_TOOL, ChecklistTools, type List, SET_TOOL, SessionChecklist } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

let folder: string;
let server: TestServer;
let h: TestHarness;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "checklist-"));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), folder);
	server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(server, { plugins: [plugin] }, context);
	seen = [];
});
afterEach(async () => {
	await h?.close(context);
	await server?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** What the model was sent, request by request. */
let seen: (readonly Message[])[];
const heard = (messages: readonly Message[] | undefined) => JSON.stringify(messages ?? null);
const count = (text: string, part: string) => text.split(part).length - 1;
const ANA = { person: "ana" as PersonId, name: "Ana" };
const CHANGED = "I changed the checklist";

type Answer = ReturnType<typeof fauxAssistantMessage>;
const call = (tool: string, args: object) =>
	fauxAssistantMessage([fauxToolCall(tool, args as never)], { stopReason: "toolUse" });
const says = (text: string) => fauxAssistantMessage([fauxText(text)]);
/** Asks the agent, which gives `answers` in turn; `between`: what happens before each. */
async function ask(text: string, answers: readonly Answer[], between: Record<number, () => Promise<unknown>> = {}) {
	h.respond(
		answers.map((answer, index) => async (request: { readonly messages: readonly Message[] }) => {
			seen.push([...request.messages]);
			await between[index]?.();
			return answer;
		}) as never,
	);
	assert.equal((await h.ask(text, context)).status, "done");
}

/** A change as a person's page makes it, but for the telling a second later (`people.test.ts` has that). */
const edit = async (act: (book: Book) => unknown) =>
	(await main()).durable.commit(async (tx) => void act(await tx.doc(BookDoc)), context);
const own = <T>(act: (own: Reading, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	h.host.root(
		async (ctx) => act(withTicks(await ctx.get(SessionChecklist, { session: h.session }), "read")!, ctx),
		context,
	);
type Reading = NonNullable<ReturnType<typeof readOf>>;
const readOf = (held: Reference<typeof SessionChecklist>) => withTicks(held, "read");
const listNow = () => own((held, ctx) => until(held.list, (list) => list !== null, ctx));
const states = (list: List | null) => list?.steps.map(({ text, state }) => `${text}: ${state}`);
const main = async () => {
	const { durable } = await h.harness(context);
	return { durable, chat: await durable.root(context) };
};
const entries = async () => (await (await main()).chat.entries({ order: "ascending" }, 200, undefined, context)).items;
const START = call(SET_TOOL, { steps: ["Read the code", "Fix the cart", "Run the tests"] });

it("sets a list once, then changes single steps, with short answers", async () => {
	await ask("Go", [
		START,
		call(CHANGE_TOOL, {
			steps: [
				{ id: 1, state: "done", note: "12 files" },
				{ id: 2, state: "doing" },
			],
		}),
		call(CHANGE_TOOL, {
			steps: [
				{ id: 9, state: "done" },
				{ id: 3, state: "blocked" },
			],
		}),
		call(SET_TOOL, { steps: ["Write the notes"], after: 3 }),
		says("On it."),
	]);
	const [set, one, wrong, added] = h.results().map(({ text }) => text);
	assert.equal(set, "Steps 1-3.");
	assert.equal(one, "1 of 3 done.");
	assert.match(wrong!, /^1 of 3 done\. No step 9 here.*Step 3 is not "blocked" yet: say why/);
	assert.equal(added, "Step 4.");
	assert.deepEqual(states(await listNow()), [
		"Read the code: done",
		"Fix the cart: doing",
		"Run the tests: todo",
		"Write the notes: todo",
	]);
	assert.equal(h.sections().has("checklist"), false, "it sees its own calls: nothing is sent beside them");
});

it("tells it at the next step of a run that goes on", async () => {
	await ask("Go", [START, call(CHANGE_TOOL, { steps: [{ id: 1, state: "done" }] }), says("Done.")], {
		1: () => edit((book) => rewordStep(book, ANA, 2, "Fix the cart on phones")),
	});
	assert.equal(count(heard(seen[1]), CHANGED), 0);
	assert.equal(count(heard(seen[2]), CHANGED), 1, "not only a second later");
	assert.equal(count(heard(seen[2]), "Fix the cart on phones"), 1);
});

it("keeps the list, and what the agent wasn't told, through a restart", async () => {
	await ask("Go", [START, says("Reading.")]);
	await edit((book) => removeStep(book, ANA, 3));
	await h.restart(context);
	assert.deepEqual(states(await listNow()), ["Read the code: doing", "Fix the cart: todo"]);
	await ask("Go on", [call(CHANGE_TOOL, { steps: [{ id: 2, state: "doing" }] }), says("Fixing.")]);
	assert.equal(count(heard(seen.at(-2)), CHANGED), 1, "before anything else is answered");
	assert.deepEqual(states(await listNow()), ["Read the code: doing", "Fix the cart: doing"]);
});

it("knows the list after a compaction, sent once and never again as it changes", async () => {
	await ask("Go", [START, call(CHANGE_TOOL, { steps: [{ id: 1, state: "done", note: "12 files" }] }), says("Read.")]);
	const { chat, durable } = await main();
	await chat.configure({ compaction: { keepRecentTokens: 1 } }, context);
	h.respond([says("They fix a shop.")]);
	const { outcome } = (await durable.waitForTask(await chat.compact(undefined, context), context)).state;
	assert.equal(outcome.status, "completed");
	assert.ok((await entries()).some(({ kind }) => kind === "pi.compaction"));
	await ask("Go on", [call(CHANGE_TOOL, { steps: [{ id: 2, state: "doing" }] }), says("Fixing.")]);
	const section = h.sections().get("checklist")!;
	assert.match(
		section,
		/1 of 3 done\n1 done: Read the code \(12 files\)\n2 todo: Fix the cart\n3 todo: Run the tests/,
	);
	assert.equal(count(heard(seen.at(-1)), "1 done: Read the code"), 1);
	await ask("And?", [says("Still.")]);
	assert.equal(h.sections().get("checklist"), section, "the same text: nothing new is sent for it");
	assert.equal(count(heard(seen.at(-1)), "Read the code (12 files)"), 1);
});

it("knows the list after a handoff, and nothing of one that is over", async () => {
	await ask("Go", [START, says("Reading.")]);
	const { chat } = await main();
	await chat.reset("Go on with the shop.", context);
	await ask("Go on", [says("Fixing.")]);
	assert.match(h.sections().get("checklist")!, /1 doing: Read the code\n2 todo: Fix the cart/);
	await edit((book) => endList(book, ANA));
	await chat.reset("Something else.", context);
	await ask("Go on", [says("Sure.")]);
	assert.equal(h.sections().has("checklist"), false);
});

it("starts a fresh list after a finished one, which can still be looked up", async () => {
	const all = [1, 2, 3].map((id) => ({ id, state: "done" }));
	await ask("Go", [START, call(CHANGE_TOOL, { steps: all }), says("Done.")]);
	await ask("Next", [call(SET_TOOL, { steps: ["Plan", "Build"] }), says("Planning.")]);
	assert.equal(h.results().at(-1)!.text, "Steps 4-5.");
	assert.deepEqual(states(await listNow()), ["Plan: doing", "Build: todo"]);
	const earlier = await own(async (held) => held.earlier.value);
	assert.deepEqual(earlier.map(states), [["Read the code: done", "Fix the cart: done", "Run the tests: done"]]);
	const progress = await own(async (held) => held.progress.value);
	assert.deepEqual(progress, { done: 0, total: 2, step: "Plan", isOver: false });
});

it("a place's switch takes the tools and all it tells from its agents, and the list stays", async () => {
	await ask("Go", [START, says("Reading.")]);
	const things = await thingsStore(server.host, context);
	const off = await things.make(
		{
			kind: ChecklistTools.name,
			workspace: h.workspace,
			name: "No checklist",
			input: { disabled: ["keep"] },
			by: { kind: "system", as: "owner" },
		},
		context,
	);
	await h.held(off, () => true, context);
	await (await main()).chat.reset("Go on.", context);
	await ask("More", [START, says("Without, then.")]);
	assert.equal(h.results().at(-1)!.isError, true);
	assert.equal(h.sections().has("checklist"), false);
	assert.deepEqual(
		(await listNow())!.steps.map(({ id }) => id),
		[1, 2, 3],
	);
});

it("sends little with every request: two short tools and a line", async () => {
	await ask("Go", [says("Hi.")]);
	const added = seen[0]!.flatMap((message) => (message.role === "system" ? (message.toolsAdded ?? []) : []));
	const own = added.filter(({ name }) => name.startsWith("edgardo__checklist__"));
	assert.deepEqual(own.map(({ name }) => name).sort(), [CHANGE_TOOL, SET_TOOL]);
	const line = h
		.sections()
		.get("codemode")!
		.split("\n")
		.find((each) => each.includes("edgardo__checklist__"))!;
	const sent = JSON.stringify(own) + line;
	assert.ok(sent.length < 2_000, `${sent.length} characters`);
});
