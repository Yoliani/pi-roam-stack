// A captain's fresh start once it is quiet, on a real server with real workers: when its turn for it comes and when not,
// what that turn may do, and that whatever comes in the middle of it comes first and is never lost. The times are short:
// the server's method takes half an hour at least, the store what a test needs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Question,
	Request,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { CrewKindV9, REST_AFTER } from "../contract.ts";
import { CaptainStore } from "../store.ts";
import { CaptainMention } from "../tag.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
/** The provider of the captain's first model. */
let provider: Awaited<ReturnType<TestPi["model"]>>["provider"];
let captain: WorkspaceId;
let chat: SessionId;
afterEach(() => pi.close());

const QUIET = "Nobody has needed you for a while";
const FRESH = "This is a fresh start after a quiet time";
const script = (code: string) => callAnswer("codemode", { code });
const rested = (note: string) => callAnswer("rested", { note });
/** Holds its turn open until the decision "GO" is there. */
const HOLD = script(`for (;;) {
	const { decisions } = await tools.edgardo__captains__crew__decisions({ about: "GO" });
	if (decisions.length > 0) return "went on";
}`);
const START = script(`return await tools.edgardo__captains__crew__start({ name: "Needed", brief: "Do it." });`);

/** Starts a Pi whose captain "Web" answers with `answers`; every context is large enough, and a minute may be shorter. */
async function begin(answers: string[], minute = 60_000) {
	const file = async (name: string, from: string, to: string) => {
		const text = await readFile(new URL(`../${name}`, import.meta.url), "utf8");
		assert.ok(text.includes(from));
		return text.replace(from, to);
	};
	pi = await testPi({
		"rest.ts": await file("rest.ts", "LITTLE = 30_000", "LITTLE = 0"),
		"schedule.ts": await file("schedule.ts", "MINUTE = 60_000", `MINUTE = ${minute}`),
	});
	const model = await pi.model("Captain", answers);
	provider = model.provider;
	captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
}
const store = <T>(act: (store: Store, ctx: Parameters<Parameters<TestPi["asServer"]>[0]>[0]) => Promise<T>) =>
	pi.asServer(async (ctx) => act(await ctx.get(CaptainStore, {}), ctx));
type Store = Awaited<ReturnType<typeof storeOf>>;
const storeOf = () => pi.asServer((ctx) => ctx.get(CaptainStore, {}));
const row = async () => (await store((s, ctx) => s.of({ captain }, ctx)))!;
/** Has the captain start fresh after `ms` of quiet. */
const restAfter = async (ms: number) => {
	const { crew } = await row();
	await store((s, ctx) => s.setRest({ crew, after: ms }, ctx));
};

const say = (text: string, whenBusy: "steer" | "followUp" = "followUp", session = chat) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text, whenBusy }, ctx);
	});
const said = (words: string, session = chat) =>
	eventually(words, async () => {
		const text = await pi.transcript(session);
		return text.includes(words) && text;
	});
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const times = (text: string, words: string) => text.split(words).length - 1;
const work = <T>(
	act: (crew: NonNullable<ReturnType<typeof workOf>>, ctx: Parameters<Parameters<typeof onCrew>[3]>[1]) => Promise<T>,
	session = chat,
) => onCrew(pi, { kind: "worker", session }, session, (crew, ctx) => act(workOf(crew)!, ctx));
const workOf = (crew: Parameters<Parameters<typeof onCrew>[3]>[0]) => withTicks(crew, "work");
const go = () => work((crew, ctx) => crew.decide({ what: "GO" }, ctx));
/** Waits until the captain is in its quiet turn. */
const inTurn = () => eventually("its quiet turn", async () => (await row()).resting);
const names = async () => (await pi.sessionsIn(captain)).map(({ name }) => name);
const text = (file: "plan" | "rules") =>
	pi.asServer(async (ctx) => {
		const thing = (await (await ctx.get(CaptainStore, {})).of({ captain }, ctx))!.files![file];
		const document = withTicks(await ctx.get(DocumentKind.contract, { workspace: captain, thing }), "read")!;
		return (await document.readText({}, ctx)).markdown;
	});

it("puts its Plan in order, keeps what is open word for word, starts fresh once, and lets nothing else through", async () => {
	const edit = (file: string, markdown: string) =>
		`await tools.pi__markdown_documents__document__write({ document: docs.${file}, markdown: ${JSON.stringify(markdown)} })`;
	// The ids are the prompt's to know; here they come in with the person's message, as a script can't read a prompt.
	await begin(["placeholder"]);
	const { files } = await row();
	const turn = script(`const docs = ${JSON.stringify(files)};
const out = [];
for (const act of [
	async () => ${edit("plan", "- Waiting: which colour? (Ana)")},
	async () => ${edit("rules", "- Mine now")},
	async () => ${edit("crewRules", "- Mine now")},
	async () => tools.edgardo__captains__crew__start({ name: "Own idea", brief: "x" }),
	async () => tools.edgardo__captains__crew__remind({ note: "x", minutes: 5 }),
	async () => tools.bash({ command: "touch own-idea" }),
	async () => tools.edgardo__captains__crew__decide({ what: "Blue is out" }),
]) out.push(await act().then(() => "ok", (error) => (String(error).includes("quiet turn") ? "refused" : String(error))));
return out.join();`);
	const model = await pi.model("Again", [
		"Blue is out. Which colour then?",
		turn,
		rested("Ana owes me a colour."),
		"x",
	]);
	await giveModel(model);
	await restAfter(1_500);
	await say("Not blue");
	const all = await said(FRESH);
	assert.match(all, /ok,refused,refused,refused,refused,refused,ok/);
	assert.equal(await text("plan"), "- Waiting: which colour? (Ana)");
	assert.doesNotMatch(await text("rules"), /Mine now/);
	const fresh = all.slice(all.indexOf(FRESH));
	for (const kept of ["Ana owes me a colour.", "Not blue", "Blue is out. Which colour then?"])
		assert.ok(fresh.includes(kept), kept);
	assert.deepEqual(await names(), ["Web"]);
	// Quiet goes on: it isn't woken for it again.
	await pause(4_000);
	assert.equal(times(await pi.transcript(chat), QUIET), 1);
	// Needed again, it answers from the new context, with its rights back.
	await say("Green");
	await eventually("its answer", async () => times(await pi.transcript(chat), "Which colour then?") >= 3);
	assert.equal((await row()).resting, false);
});

it("waits while its crew works, a person is asked, or a tag or a proposed goal is open", async () => {
	await begin(["Noted.", rested("Nothing open."), "Again."]);
	const model = await pi.model("Crew", [callAnswer("bash", { command: "sleep 6" }), "Done."]);
	const member = await pi.makeSession(captain, "Member", { model });
	await restAfter(1_000);
	await say("Work", "followUp", member);
	await say("Hello");
	await said("Noted.");
	await pause(3_500);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET), "its crew works");
	const other = await pi.makeSession(captain, "Asker", { model: null });
	const request = await agentAsks(
		pi.server().host,
		other,
		Question,
		{ input: { question: "Which?" }, why: "x" },
		context,
	);
	await said("Done.");
	await pause(3_500);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET), "a crew session waits for a person");
	assert.ok(request);
	await pi.asServer(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
		await place.archiveWorkspace({ workspace: other, archived: true }, ctx);
	});
	await said(QUIET);
	await said(FRESH);
});

it("doesn't start while a tag or a proposed goal is open", async () => {
	await begin(["Noted.", "Seen.", rested("Nothing open."), "Again."]);
	await restAfter(1_000);
	const elsewhere = await pi.makeSession(pi.root, "Checkout", { model: await pi.model("Chat", ["ok"]) });
	await tag(elsewhere, "look here");
	await said("look here");
	await said("Noted.");
	await pause(3_000);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET));
	const [open] = await store((s, ctx) => s.tagsOf({ captain }, ctx));
	// Before the tag is closed: between the two it would be quiet, for long enough on a busy machine.
	const terms = { title: "Fast", metric: null, parts: null, proof: "bench", crew: 2, budget: null };
	await work((crew, ctx) => crew.propose({ terms, call: "p" }, ctx));
	await work((crew, ctx) =>
		crew.reply({ chat: elsewhere, tag: open!.tag, text: "Yes.", more: false, call: "a" }, ctx),
	);
	await pause(3_000);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET));
	await onCrew(pi, pi.owner, captain, (crew, ctx) =>
		withTicks(crew, "edit")!.settle({ goal: 1, revision: 1, to: "declined", note: "" }, ctx),
	);
	await said("Seen.");
	await said(FRESH);
});

const tag = async (session: SessionId, words: string) => {
	const link = await pi.server().client(pi.owner, context);
	await link.root(async (ctx) => {
		const there = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN }), "send")!;
		const parts = [mentionPart(CaptainMention, { captain }, "Web"), ` ${words}`];
		await there.submit({ parts, whenBusy: "followUp", requestId: words }, ctx);
	}, context);
};

const REMIND = script(
	`return await tools.edgardo__captains__crew__remind({ note: "came in the middle", minutes: 5 });`,
);
for (const [what, first, arrive] of [
	["a person's message", [], () => say("came in the middle", "steer")],
	[
		"a tag",
		[],
		async () => {
			const elsewhere = await pi.makeSession(pi.root, "Checkout", { model: await pi.model("Chat", ["ok"]) });
			await tag(elsewhere, "came in the middle");
			await eventually("it is on its way", async () =>
				(await store((s, ctx) => s.tagsOf({ captain }, ctx))).some(({ state }) => state === "sent"),
			);
		},
	],
	[
		"a crew session's report",
		[],
		async () => {
			const member = (await pi.sessionsIn(captain)).find(({ name }) => name === "Member")!.session;
			await work(
				(crew, ctx) => crew.report({ run: "7", outcome: "answered", text: "came in the middle" }, ctx),
				member,
			);
			await eventually(
				"it is on its way",
				async () => (await store((s, ctx) => s.waiting({ captain }, ctx))).length === 0,
			);
		},
	],
	["a reminder", [REMIND], () => pause(7_000)],
] as const)
	it(`deals first with ${what} that comes in the middle, with its rights back, and starts fresh the next time`, async () => {
		const answers = [...first, "Noted.", HOLD, START, "Dealt with it.", rested("All done."), "Later."];
		await begin(answers, 1_000);
		await pi.makeSession(captain, "Member", { model: null });
		await restAfter(1_500);
		await say("Hello");
		await inTurn();
		await assert.rejects(
			work((crew, ctx) => crew.start({ name: "Own idea", brief: "x" }, ctx)),
			/this is your quiet turn/,
		);
		await arrive();
		// Not before the next quiet time.
		await restAfter(3_000);
		await go();
		const all = await said("Dealt with it.");
		// What it was given, not what it called itself.
		const given = all.split("\n").filter((line) => line.startsWith('[{"role":"user"'));
		assert.equal(times(given.join("\n"), "came in the middle"), 1, "it is there once");
		assert.doesNotMatch(all, new RegExp(FRESH), "nothing is put away under it");
		assert.ok((await names()).includes("Needed"), "it can start a session again");
		assert.equal((await row()).resting, false);
		if (what === "a tag") {
			const [open] = await store((s, ctx) => s.tagsOf({ captain }, ctx));
			await work((crew, ctx) =>
				crew.reply({ chat: open!.chat, tag: open!.tag, text: "Yes.", more: false, call: "a" }, ctx),
			);
		}
		await said(FRESH);
		assert.equal(times(await pi.transcript(chat), QUIET), 2);
	});

it("keeps its context for a message that waits for the end of its quiet turn", async () => {
	await begin(["Noted.", HOLD, rested("Nothing open."), START, "Dealt with it.", rested("All done."), "Later."]);
	await restAfter(1_500);
	await say("Hello");
	await inTurn();
	await say("came in the middle");
	await restAfter(3_000);
	await go();
	const all = await said("Dealt with it.");
	assert.equal(times(all, "came in the middle"), 1);
	assert.doesNotMatch(all, new RegExp(FRESH));
	assert.ok((await names()).includes("Needed"));
	await said(FRESH);
});

for (const how of ["fails", "is stopped"] as const)
	it(`keeps its context when its quiet turn ${how}, tries again only once it was needed, and has its rights back`, async () => {
		const hold = how === "fails" ? [] : [HOLD];
		await begin(["Noted.", ...hold, START, "Dealt with it.", rested("All done."), "Later."]);
		await restAfter(1_500);
		await say("Hello");
		await said("Noted.");
		if (how === "fails")
			await pi.asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: provider }, ctx));
		await said(QUIET);
		if (how === "is stopped") {
			await inTurn();
			await pi.asServer(async (ctx) => (await ctx.get(SessionControl, { session: chat })).stop({}, ctx));
		}
		const ended = how === "fails" ? "failed" : "stopped";
		await eventually("its end", async () => (await stateOf()) === ended);
		await pause(4_000);
		assert.equal(times(await pi.transcript(chat), QUIET), 1, "it isn't tried again");
		assert.doesNotMatch(await pi.transcript(chat), new RegExp(FRESH));
		// As a server has it that heard nothing of the end.
		const { crew } = await row();
		await store((s, ctx) => s.setResting({ crew, on: true }, ctx));
		if (how === "fails") {
			// The crew's default model went with the provider.
			const asked = JSON.stringify({ name: "Needed", brief: "Do it.", model: await pi.model("Crew", ["ok"]) });
			const start = script(`return await tools.edgardo__captains__crew__start(${asked});`);
			await giveModel(await pi.model("Back", ["Noted.", start, "Dealt with it.", rested("All done."), "Later."]));
		}
		await say("I need you");
		const all = await said("Dealt with it.");
		assert.doesNotMatch(all, new RegExp(FRESH), "its context is the one before");
		assert.ok((await names()).includes("Needed"), "it directs its crew again");
		assert.equal((await row()).resting, false);
		await said(FRESH);
		assert.equal(times(await pi.transcript(chat), QUIET), 2);
	});

/** How the captain's chat stands. */
const stateOf = () =>
	pi.asServer(async (ctx) => {
		const [facts] = await (await ctx.get(Things, {})).factsOf({ rows: [chat] }, ctx);
		return (facts?.summary as { readonly run: string } | null)?.run;
	});
const giveModel = (model: Parameters<TestPi["setModel"]>[1]) => pi.setModel(chat, model);

it("waits while a subagent of its own works", async () => {
	await begin(["placeholder"]);
	const own = await pi.model("Sub", [callAnswer("bash", { command: "sleep 6" }), "Looked."]);
	const asked = JSON.stringify({ name: "Look", task: "Look around", model: own });
	const spawn = script(`return await tools.pi__subagents__tools__spawn(${asked});`);
	await giveModel(await pi.model("Again", [spawn, "Handed out.", "Heard.", rested("All done."), "Later."]));
	await restAfter(1_000);
	await say("Hello");
	await said("Handed out.");
	await pause(3_500);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET));
	const all = await said(QUIET);
	assert.ok(all.indexOf("Heard.") > 0 && all.indexOf("Heard.") < all.indexOf(QUIET), "its report comes first");
	await said(FRESH);
});

it("waits while its own question stands in the Inbox", async () => {
	await begin(["Noted.", "Seen.", rested("Nothing open."), "Again."]);
	const input = { question: "Merge it?" };
	const request = await agentAsks(pi.server().host, chat, Question, { input, why: "x" }, context);
	await restAfter(1_000);
	await say("Hello");
	await said("Noted.");
	await pause(3_500);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET));
	const link = await pi.server().client(pi.owner, context);
	await link.root(async (ctx) => {
		await withTicks(await ctx.get(Request, { request }), "respond")!.decline({ why: "Not now" }, ctx);
	}, context);
	await said(QUIET);
	await said(FRESH);
});

it("keeps its time and its reminders over a restart and a fresh start", async () => {
	const list = script(`await tools.edgardo__captains__crew__remind({ note: "Look at the docs", minutes: 900 });
return await tools.edgardo__captains__crew__reminders({});`);
	await begin([list, "Noted.", rested("x")]);
	await restAfter(5_000);
	await say("Hello");
	await said("Noted.");
	await pi.restart();
	await said(FRESH);
	// In its new context the script starts over: it sets another, and then lists both.
	await say("Which reminders?");
	const both = /reminders\\*":\[.*Look at the docs.*Look at the docs/;
	await eventually("both", async () => {
		const now = await pi.transcript(chat);
		return both.test(now.slice(now.indexOf(FRESH)));
	});
	assert.equal(times(await pi.transcript(chat), QUIET), 1);
});

it("is the person's to choose: new captains after two hours, never when switched off", async () => {
	await begin(["Noted.", rested("x")]);
	assert.equal((await row()).restAfter, REST_AFTER);
	const set = (after: number) =>
		onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.setRest({ after }, ctx));
	await assert.rejects(set(60_000), /half an hour at least/);
	await set(3_600_000);
	assert.equal((await row()).restAfter, 3_600_000);
	await onCrew(pi, { kind: "worker", session: chat }, chat, async (crew) => {
		assert.equal(withTicks(crew, "edit"), undefined, "no agent changes it");
	});
	await set(0);
	await say("Hello");
	await said("Noted.");
	await pause(3_000);
	assert.doesNotMatch(await pi.transcript(chat), new RegExp(QUIET));
});

it("goes on serving a session still on version 9", async () => {
	await begin(["Noted."]);
	await onCrew(pi, { kind: "worker", session: chat }, chat, async (_crew, ctx, where) => {
		const old = withTicks(await ctx.get(CrewKindV9.contract, where), "work")!;
		assert.deepEqual((await old.list({}, ctx)).crew, []);
	});
});
