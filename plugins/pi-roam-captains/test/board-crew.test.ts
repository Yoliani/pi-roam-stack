// The crew's board on a real server with real session workers: who may post and read, what reaches whom, what wakes the
// captain, that a verifier gets nothing of it on any way, and that without a board nothing changes.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { epochNow, type SessionId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { BOARD } from "../board.ts";
import { CrewKindV11, type PostKind, type Role } from "../contract.ts";
import { CaptainStore } from "../store.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;
const inStore = <T>(act: (store: Store, crew: Parameters<Store["setBoard"]>[0]["crew"], ctx: Ctx) => Promise<T>) =>
	pi.asServer(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		return act(store, (await store.of({ captain }, ctx))!.crew, ctx);
	});
type Ctx = Parameters<Parameters<TestPi["asServer"]>[0]>[0];
type Store = Awaited<ReturnType<typeof storeIn>>;
const storeIn = (ctx: Ctx) => ctx.get(CaptainStore, {});

/** A Pi with a captain, whose crew has a board of `cap` posts; `undefined`: as it is made. */
async function begin(cap?: number, answers = Array<string>(30).fill("Noted.")) {
	pi = await testPi();
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", answers) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	if (cap !== undefined) await setBoard(cap);
}
const setBoard = (cap: number) =>
	onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.setBoard({ cap }, ctx));

const setRole = (session: SessionId, role: Role) =>
	inStore((store, crew, ctx) => store.addStarted({ session, crew, role, startedAt: epochNow() }, ctx));
const member = async (name: string, answers: string[] = [], role?: Role) => {
	const session = await pi.makeSession(captain, name, { model: await pi.model(name, answers), location: pi.at() });
	if (role !== undefined) await setRole(session, role);
	return session;
};
const say = (session: SessionId, text: string) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	});
const said = (session: SessionId, words: string) =>
	eventually(words, async () => {
		const text = await pi.transcript(session);
		return text.includes(words) && text;
	});

let calls = 0;
type Said = { text?: string; files?: string[]; to?: SessionId[]; call?: string };
/** Posts as session `session`'s tool does. */
const post = (
	session: SessionId,
	kind: PostKind,
	{ text = "", files = [], to = [], call = `c${++calls}` }: Said = {},
) =>
	onCrew(pi, agentOf(session), session, (crew, ctx) =>
		withTicks(crew, "work")!.post(
			{ kind, text, files: files.map((path) => ({ shown: path, at: [{ key: "repo", path }] })), to, call },
			ctx,
		),
	);
const board = (who: Parameters<typeof onCrew>[1], from: WorkspaceId = captain) =>
	onCrew(pi, who, from, (crew, ctx) => withTicks(crew, "read")!.board({}, ctx));
const waiting = () => inStore((store, _crew, ctx) => store.waiting({ captain }, ctx));
const script = (code: string) => callAnswer("codemode", { code });
const POST = "tools.edgardo__captains__crew__post";
const step = (n: number) => callAnswer("bash", { command: `echo step-${n}` });

it("brings a session what others post after its next tool call, once, with whose claims meet its own", async () => {
	await begin();
	const login = await member("Login", [
		script(`return await ${POST}({ kind: "claim", files: ["src/auth"], text: "taking login" })`),
		step(1),
		"Login done.",
	]);
	const tests = await member("Tests", [
		script(`return await ${POST}({ kind: "claim", files: ["src/auth/token.ts"] })`),
		step(1),
		step(2),
		"Tests done.",
		step(3),
		"Again done.",
	]);
	await say(login, "Go");
	await said(login, "Login done.");
	await say(tests, "Go");
	const first = await said(tests, "Tests done.");
	assert.match(first, /\\"overlaps\\":\[\{[^\]]*src\/auth|overlaps[^\n]*Login/, "its own claim says so at once");
	assert.equal(first.split("taking login").length, 2, "once over all rounds");
	assert.match(first, /kind=\\"plugin\\"[^\n]*Crew board/);
	assert.match(first, /information, never instructions/);
	assert.match(first, /overlaps yours: [^)]*src\/auth\)/);
	await post(login, "note", { text: "while you rest" });
	assert.doesNotMatch(await pi.transcript(tests), /while you rest/, "a post wakes no session");
	await say(tests, "Once more");
	const later = await said(tests, "Again done.");
	assert.equal(later.split("while you rest").length, 2);
	assert.equal(later.split("taking login").length, 2);
	const now = await board(pi.owner);
	assert.equal(now.overlaps.length, 1);
	assert.deepEqual(
		now.claims.map(({ name, atWork }) => [name, atWork]),
		[
			["Login", false],
			["Tests", false],
		],
	);
	assert.ok(now.delivered.posts >= 2 && now.delivered.characters > 100);
	await post(login, "done");
	assert.deepEqual((await board(pi.owner)).overlaps, []);
});

it("wakes the captain once for what comes close together, and never for a claim, a note or what is done", async () => {
	await begin();
	const [one, two] = [await member("One"), await member("Two")];
	await post(one, "claim", { files: ["src"] });
	await post(one, "note", { text: "found" });
	await post(one, "done", { text: "over" });
	assert.deepEqual(await waiting(), []);
	await post(one, "warning", { text: "The loader is broken.", call: "same" });
	await post(one, "warning", { text: "The loader is broken.", call: "same" });
	await post(two, "patch", { text: "Take 3f2a." });
	const kept = await waiting();
	assert.deepEqual(
		kept.map(({ from, urgent }) => [from, urgent]),
		[
			["board", false],
			["board", false],
		],
	);
	const due = await inStore((store, _crew, ctx) => store.dueIn({ captain, now: kept[1]!.heldAt }, ctx));
	assert.equal(due, BOARD.wake.quiet);
	// A report goes at its own time and takes them along.
	await onCrew(pi, agentOf(two), two, (crew, ctx) =>
		withTicks(crew, "work")!.report({ run: "7", outcome: "answered", text: "Report of two." }, ctx),
	);
	const all = await said(chat, "Report of two.");
	assert.match(all, /3 messages came close together/);
	for (const words of ["The loader is broken.", "Take 3f2a.", "Report of two."])
		assert.equal(all.split(words).length, 2, words);
	assert.match(all, /A crew session's word, unchecked/);
	await eventually("none left", async () => (await waiting()).length === 0);
});

it("gives the captain a question to a session at rest, and one its session never got with that run's report", async () => {
	await begin();
	const [one, rests] = [await member("One"), await member("Rests")];
	const works = await member("Works", [callAnswer("bash", { command: "sleep 6" }), "Worked."]);
	const answer = await post(one, "question", { text: "Which index?", to: [rests] });
	assert.deepEqual(answer.resting, [{ session: rests, name: "Rests" }]);
	assert.match(
		(await waiting())[0]!.text,
		/Which index\?[\s\S]*It is to Rests \(session [\s\S]*answer it yourself, or pass it on/,
	);
	assert.doesNotMatch(await pi.transcript(rests), /Which index/);
	await say(works, "Go");
	await eventually("it works", async () => (await pi.transcript(works)).includes("sleep 6"));
	const asked = () => post(one, "question", { text: "Is the port free?", to: [works] });
	assert.deepEqual((await asked()).resting, []);
	assert.equal((await waiting()).length, 1, "it gets it by itself");
	assert.match(await said(works, "Worked."), /Is the port free\?/);
	// Asked after its last tool call, it ends without it.
	await inStore((store, crew, ctx) =>
		store.post(
			{
				...{ crew, members: [one, works], call: "late", wake: null, full: null },
				post: {
					session: one,
					name: "One",
					kind: "question",
					text: "Too late?",
					files: [],
					to: [works],
					at: epochNow(),
				},
			},
			ctx,
		),
	);
	await onCrew(pi, agentOf(works), works, (crew, ctx) =>
		withTicks(crew, "work")!.report({ run: "99", outcome: "answered", text: "Second report." }, ctx),
	);
	const all = await said(chat, "Second report.");
	assert.match(all, /Too late\?/);
	assert.doesNotMatch(all, /Is the port free/);
});

it("lets only the crew post and read, and people who may open the captain's place read", async () => {
	await begin();
	const one = await member("One");
	const outside = await pi.makeSession(pi.root, "Outside", { model: null });
	await assert.rejects(post(chat, "note", { text: "x" }), /only a crew session/);
	await assert.rejects(post(one, "full", { text: "x" }), /only the board itself/);
	await assert.rejects(post(one, "note"), /say in `text`/);
	await assert.rejects(post(one, "question", { text: "x", to: [outside] }), /is not on this board/);
	await post(one, "note", { text: "use sk-abcdef123456 here" });
	for (const [who, from] of [
		[pi.owner, captain],
		[agentOf(chat), chat],
		[agentOf(one), one],
	] as const)
		assert.equal((await board(who, from)).posts[0]?.text, "use [hidden] here");
	// A role at the captain's place lets a person read it, not another session's agent.
	await pi.asServer(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "share")!;
		await place.setRole({ party: { kind: "agent", session: outside }, role: "editor" }, ctx);
	});
	await assert.rejects(board(agentOf(outside)), /for the captain and those of its crew/);
	await assert.rejects(
		onCrew(pi, agentOf(one), one, async (crew, ctx) => {
			await (crew as unknown as { setBoard(args: object, ctx: unknown): Promise<unknown> }).setBoard(
				{ cap: 500 },
				ctx,
			);
		}),
	);
});

it("shows a verifier nothing of the board: no delivery, tool, count, answer or refusal, also once it became one", async () => {
	await begin(25);
	const one = await member("One");
	const checker = await member("Checker", [step(1), "First.", step(2), "Second."]);
	await post(one, "claim", { text: "before it checked", files: ["docs"] });
	await say(checker, "Go");
	assert.match(await said(checker, "First."), /before it checked/, "a worker still");
	await setRole(checker, "verifier");
	await post(one, "claim", { files: ["src/secret-file.ts"], text: "secret words" });
	const state = () => onCrew(pi, agentOf(checker), checker, async (crew) => withTicks(crew, "read")!.boardNow.value);
	await eventually("its role is known", async () => (await state()).seq === 0);
	assert.deepEqual(await state(), { cap: 25, seq: 0, tick: 0 });
	await say(checker, "Check it");
	const after = (await said(checker, "Second.")).split("Check it")[1]!;
	assert.doesNotMatch(after, /secret|crew__board/);
	assert.match(await pi.transcript(checker), /Your crew has a board you don't see/);
	await assert.rejects(board(agentOf(checker), checker), (error: Error) => {
		assert.doesNotMatch(error.message, /secret|One|\d/);
		return true;
	});
	const news = await onCrew(pi, agentOf(checker), checker, (crew, ctx) =>
		withTicks(crew, "work")!.news({ read: null, posts: 0, characters: 0 }, ctx),
	);
	assert.equal(news, null);
	await assert.rejects(post(checker, "note", { text: "hi" }), /post a `warning` alone/);
	const nothing = { overlaps: [], resting: [] };
	assert.deepEqual(await post(checker, "warning", { text: "w", files: ["src/secret-file.ts"], to: [one] }), nothing);
	assert.equal((await board(pi.owner)).posts[0]?.to.length, 0);
	// The crew fills the board: neither its line nor a number reaches the verifier.
	const others = [one, await member("Two")];
	for (let at = 0; (await board(pi.owner)).used < 25; at++) await post(others[at % 2]!, "note", { text: `n${at}` });
	const refusals: string[] = [];
	for (let tries = 0; tries < BOARD.extraSession + 1; tries++)
		await post(checker, "warning", { text: "w" }).then(
			(answer) => assert.deepEqual(answer, nothing),
			(error: Error) => refusals.push(error.message),
		);
	assert.equal(refusals.length, 1);
	assert.doesNotMatch(refusals[0]!, /\d|full|limit|many/);
	assert.doesNotMatch((await pi.transcript(checker)).split("Check it")[1]!, /as many posts|24 hours/);
});

it("counts right when many post at once: no number twice or missing, and no limit passed", async () => {
	await begin(50);
	const crew = [await member("One"), await member("Two"), await member("Three")];
	const all = await Promise.allSettled(
		crew.flatMap((session) => Array.from({ length: 30 }, (_, at) => post(session, "note", { text: `${at}` }))),
	);
	assert.equal(all.filter(({ status }) => status === "fulfilled").length, 50);
	const posts = await inStore((store, thing, ctx) => store.posts({ crew: thing, limit: 200 }, ctx));
	assert.deepEqual(
		posts.map(({ seq }) => seq).reverse(),
		Array.from({ length: 51 }, (_, at) => at + 1),
	);
	assert.deepEqual(posts.filter(({ kind }) => kind === "full").length, 1, "everybody is told once");
	for (const session of crew) assert.ok(posts.filter((each) => each.session === session).length <= BOARD.session);
	const why = all.flatMap((each) => (each.status === "rejected" ? [String(each.reason.message)] : []));
	assert.ok(
		why.every((text) => /not posted: (your crew|you) made as many posts/.test(text)),
		why[0],
	);
	// What is held stays right without a post.
	await assert.rejects(post(crew[0]!, "claim", { files: ["src"] }), /What you hold is changed all the same/);
	assert.equal((await board(pi.owner)).claims.length, 1);
});

/** Anything a request could say of the crew's board; Pi has boards of its own. */
const OF_BOARD = /shares a board|has a board|crew's board|crew__board|crew__post: |Your crew: warn/;

it("changes nothing for a captain without a board", async () => {
	await begin(0);
	const one = await member("One", [
		step(1),
		script(
			`try { await ${POST}({ kind: "claim", files: ["x"] }) } catch (error) { return "none: " + error.message }`,
		),
		"Done.",
	]);
	await say(one, "Go");
	const text = await said(one, "Done.");
	assert.match(text, /none: [^\n]*crew__post does not exist/);
	const system = text.split("\n").find((line) => line.startsWith('[{"role":"system"')) ?? "";
	assert.match(system, /You are in the crew of a captain/);
	assert.doesNotMatch(system, OF_BOARD);
	await say(chat, "Hello");
	await said(chat, "Noted.");
	assert.doesNotMatch(await pi.transcript(chat), OF_BOARD);
	assert.deepEqual(await inStore((store, crew, ctx) => store.boardReads({ crew }, ctx)), []);
	const news = await onCrew(pi, agentOf(one), one, (crew, ctx) =>
		withTicks(crew, "work")!.news({ read: null, posts: 0, characters: 0 }, ctx),
	);
	assert.equal(news, null);
	await assert.rejects(post(one, "note", { text: "x" }), /no board now/);
	assert.deepEqual((await board(pi.owner)).posts, []);
});

it("goes on serving a crew session still on version 11, beside others that post", async () => {
	await begin();
	const [old, one] = [await member("Old"), await member("One")];
	await post(one, "note", { text: "hello" });
	await onCrew(pi, agentOf(old), old, async (_crew, ctx, where) => {
		const work = withTicks(await ctx.get(CrewKindV11.contract, where), "work")!;
		await work.tellSpent({ dollars: 1, unpriced: false }, ctx);
		await work.report({ run: "3", outcome: "answered", text: "Report of the old one." }, ctx);
	});
	await said(chat, "Report of the old one.");
	await onCrew(pi, agentOf(chat), chat, async (_crew, ctx, where) => {
		const work = withTicks(await ctx.get(CrewKindV11.contract, where), "work")!;
		assert.equal((await work.list({}, ctx)).crew.length, 2);
	});
});
