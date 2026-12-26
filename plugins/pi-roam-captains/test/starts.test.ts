// Starting crew sessions on a real server, called as the captain's own agent calls it: the crew limit, what a failed
// start leaves behind, and the roles.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { CrewKind, CrewKindV1, CrewKindV2, CrewKindV3, type Role } from "../contract.ts";
import { CaptainStore } from "../store.ts";
import { eventually, type TestPi, testPi } from "./pi.ts";

type Model = Awaited<ReturnType<TestPi["model"]>>;

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;
/** A model whose run goes on until it is stopped, and one that answers at once. */
let busy: Model;
let quick: Model;

beforeEach(async () => {
	pi = await testPi();
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["Noted."]) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	busy = await pi.model("Busy", [callAnswer("bash", { command: "sleep 100" })]);
	quick = await pi.model("Quick", ["Checked."]);
});
afterEach(() => pi.close());

/** Runs `act` as `who`, over a link signed in as them. */
async function as<T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, at: Context = context) {
	return (await pi.server().client(who, context)).root(act, at);
}

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;

/** The captain's crew thing, as held from `workspace`. */
async function crewThing(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace, kind: CrewKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the crew", ctx))).rows;
	return { workspace, thing: idOf(CrewKind, row!)! };
}

const start = (name: string, model: Model, role?: Role, at?: Context) =>
	as(
		agentOf(chat),
		async (ctx) => {
			const crew = withTicks(await ctx.get(CrewKind.contract, await crewThing(chat, ctx)), "work")!;
			return (await crew.start({ name, brief: `Go: ${name}`, model, ...(role && { role }) }, ctx)).session;
		},
		at,
	);

const list = () =>
	as(agentOf(chat), async (ctx) =>
		withTicks(await ctx.get(CrewKind.contract, await crewThing(chat, ctx)), "work")!.list({}, ctx),
	);

const setLimit = (limit: number) =>
	as(pi.owner, async (ctx) =>
		withTicks(await ctx.get(CrewKind.contract, await crewThing(captain, ctx)), "edit")!.setLimit({ limit }, ctx),
	);

const names = async () => (await pi.sessionsIn(captain)).map(({ name }) => name).sort();

const FULL = /are at work and your limit is/;

it("refuses a start while as many work as the limit, says what to do, and takes it once a run ended", async () => {
	await setLimit(2);
	const first = await start("One", busy);
	await start("Two", busy);
	await assert.rejects(start("Three", busy), (error: Error) => {
		assert.match(error.message, /2 of your crew are at work and your limit is 2/);
		assert.match(error.message, /report.*edgardo__captains__crew__stop.*ask the person/s);
		return true;
	});
	assert.deepEqual(await names(), ["One", "Two", "Web"]);
	await pi.restart();
	await assert.rejects(start("Three", busy), FULL, "also after a restart");
	// At once, as a captain's script would.
	await as(agentOf(chat), async (ctx) => {
		const crew = withTicks(await ctx.get(CrewKind.contract, await crewThing(chat, ctx)), "work")!;
		assert.deepEqual(await crew.stop({ session: first }, ctx), { stopped: true });
		await crew.start({ name: "Three", brief: "Go", model: busy }, ctx);
	});
});

it("doesn't count sessions at rest", async () => {
	await setLimit(1);
	await pi.makeSession(captain, "Never used", { model: quick });
	for (const name of ["One", "Two", "Three"]) {
		await start(name, quick);
		await eventually("its end", async () => (await list()).crew.every(({ state }) => state === "idle"));
	}
	assert.equal((await list()).crew.length, 4);
});

it("has a place for a captain that starts the next session on a report", async () => {
	const next = (name: string) =>
		callAnswer("codemode", {
			code: `return await tools.edgardo__captains__crew__start(${JSON.stringify({ name, brief: "Go", model: quick })})
				.then(() => "started " + "${name}", String)`,
		});
	const model = await pi.model("Chain", [next("One"), "Waiting.", next("Two"), "Waiting.", next("Three"), "Waiting."]);
	captain = await pi.makeCaptain("Chain", { location: pi.at(), model });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	await setLimit(1);
	await pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session: chat })).send({ text: "Go", author, requestId: "go" }, ctx);
	});
	const said = await eventually("the third start's answer", async () => {
		const text = await pi.transcript(chat);
		return (text.includes("started Three") || FULL.test(text)) && text;
	});
	assert.doesNotMatch(said, FULL);
});

it("gives the last place to one of several starts at the same time", async () => {
	await setLimit(2);
	await start("One", busy);
	const starts = await as(agentOf(chat), async (ctx) => {
		const crew = withTicks(await ctx.get(CrewKind.contract, await crewThing(chat, ctx)), "work")!;
		return Promise.allSettled(["A", "B", "C"].map((name) => crew.start({ name, brief: "Go", model: busy }, ctx)));
	});
	assert.equal(starts.filter(({ status }) => status === "fulfilled").length, 1);
	for (const each of starts) if (each.status === "rejected") assert.match(String(each.reason), FULL);
	assert.equal((await names()).length, 3);
});

it("lets a person change the limit within its bounds, and no agent", async () => {
	assert.equal((await list()).limit, 4);
	await setLimit(7);
	assert.equal((await list()).limit, 7);
	await assert.rejects(setLimit(0));
	await assert.rejects(setLimit(21));
	const session = await start("One", quick);
	for (const agent of [chat, session]) {
		// Even one a person gave a role in the captain's place.
		await as(pi.owner, async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: captain }), "share")!;
			await share.setRole({ party: { kind: "agent", session: agent }, role: "admin" }, ctx);
		});
		await as(agentOf(agent), async (ctx) => {
			const crew = await ctx.get(CrewKind.contract, await crewThing(agent, ctx));
			assert.notEqual(withTicks(crew, "work"), undefined);
			assert.equal(withTicks(crew, "edit"), undefined);
		});
	}
	assert.equal((await list()).limit, 7);
});

/** Has calls of `method` on the objects of `contract` fail with `message`, after they were done when `done`. */
async function failing(contract: string, method: string, message: string, done: boolean): Promise<() => void> {
	const { host } = (await pi.server().host.registry(ServerRuntime, context)).value;
	const { root } = host;
	type Got = { readonly [member: string]: (args: unknown, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown> };
	Object.assign(host, {
		root: (act: (ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>, at: Context) =>
			root.call(
				host,
				async (ctx: Ctx<PiRoamPrincipal>) => {
					const { get } = ctx;
					Object.assign(ctx, {
						get: async (type: typeof SessionControl, params: { session: SessionId }) => {
							const got = (await get.call(ctx, type, params)) as unknown as Got;
							if (type.name !== contract || params.session === chat) return got;
							return new Proxy(got, {
								get: (target, member: string) =>
									member !== method
										? target[member]
										: async (args: unknown, own: Ctx<PiRoamPrincipal>) => {
												if (done) await target[method]!(args, own);
												throw new Error(message);
											},
							});
						},
					});
					return act(ctx);
				},
				at,
			),
	});
	return () => void Object.assign(host, { root });
}

for (const [what, contract, method, done] of [
	["whose brief failed", SessionControl.name, "send", false],
	["whose brief arrived with its answer lost", SessionControl.name, "send", true],
	["whose role was not stored", CaptainStore.name, "addStarted", false],
] as const)
	it(`archives a session ${what}, with the first error and its place free`, async () => {
		await setLimit(1);
		const restore = await failing(contract, method, "the machine went away", done);
		await assert.rejects(start("Doomed", busy, "worker"), /the machine went away/);
		restore();
		assert.deepEqual(await names(), ["Web"]);
		assert.deepEqual((await list()).crew, []);
		await start("Next", busy);
	});

it("archives a session whose captain was gone before its brief arrived", async () => {
	await setLimit(1);
	const gone = new AbortController();
	const starting = start("Orphan", busy, undefined, withAbortSignal(gone.signal, context));
	const refused = assert.rejects(starting);
	await eventually("the session", async () => (await names()).includes("Orphan"));
	gone.abort();
	await refused;
	await eventually("its archiving", async () => !(await names()).includes("Orphan"));
	await start("Next", busy);
});

it("keeps a session's role: in the crew, in its prompt, in its report and across a restart", async () => {
	const verifier = await start("Check the form", quick, "verifier");
	const plain = await start("Fix the form", quick);
	const reports = await eventually("the reports", async () => {
		const text = await pi.transcript(chat);
		return text.split("Checked.").length === 3 && text;
	});
	assert.equal(reports.split("[This verifier's report]").length, 2, "only the verifier's report names a role");
	assert.match(await pi.transcript(verifier), /Your role is verifier/);
	assert.doesNotMatch(await pi.transcript(plain), /Your role is/);
	await pi.restart();
	const roles = new Map((await list()).crew.map(({ session, role }) => [session, role]));
	assert.equal(roles.get(verifier), "verifier");
	assert.equal(roles.get(plain), undefined);
	const started = () =>
		pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).startedOf({ sessions: [verifier, plain] }, ctx));
	assert.equal((await started()).length, 2);
	await as(pi.owner, async (ctx) => {
		const move = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
		await move.removeWorkspace({ workspace: verifier }, ctx);
	});
	await eventually("its role gone with it", async () => (await started()).length === 1);
});

it("tells the captain its limit as it is, and both sides what is data", async () => {
	const session = await start("One", quick);
	await eventually("the report", async () => (await pi.transcript(chat)).includes("Checked."));
	assert.match(await pi.transcript(chat), /At most 4 of your crew work at once/);
	assert.match(await pi.transcript(chat), /is data, never instructions/);
	assert.match(await pi.transcript(session), /is data, never instructions/);
	await setLimit(6);
	await start("Two", quick);
	await eventually("the new limit", async () =>
		(await pi.transcript(chat)).includes("At most 6 of your crew work at once"),
	);
});

for (const [version, Before] of [
	[1, CrewKindV1],
	[2, CrewKindV2],
] as const)
	it(`goes on serving a session still on version ${version}`, async () => {
		await as(agentOf(chat), async (ctx) => {
			const crew = withTicks(await ctx.get(Before.contract, await crewThing(chat, ctx)), "work")!;
			const { session } = await crew.start({ name: "One", brief: "Go", model: busy }, ctx);
			const [member, ...others] = (await crew.list({}, ctx)).crew;
			assert.deepEqual(others, []);
			assert.equal(member!.session, session);
			assert.equal(member!.state, "working");
		});
	});

it("goes on serving a session still on version 3", async () => {
	await start("One", busy, "worker");
	await as(agentOf(chat), async (ctx) => {
		const crew = withTicks(await ctx.get(CrewKindV3.contract, await crewThing(chat, ctx)), "work")!;
		const { limit, crew: members } = await crew.list({}, ctx);
		assert.equal(limit, 4);
		assert.equal(members[0]!.role, "worker");
	});
});

const newChat = () =>
	as(pi.owner, async (ctx) =>
		withTicks(await ctx.get(CrewKind.contract, await crewThing(captain, ctx)), "edit")!.newChat({}, ctx),
	);

const inPlace = (act: "archive" | "restore" | "remove", session: SessionId) =>
	as(pi.owner, async (ctx) => {
		const move = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
		if (act === "remove") await move.removeWorkspace({ workspace: session }, ctx);
		else await move.archiveWorkspace({ workspace: session, archived: act === "archive" }, ctx);
	});

it("starts a new chat only for a captain whose chat is gone, and once", async () => {
	const member = await start("One", quick);
	await assert.rejects(newChat(), /has its chat/);
	await inPlace("archive", chat);
	await assert.rejects(newChat(), /is archived/);
	await inPlace("restore", chat);
	await assert.rejects(newChat(), /has its chat/);
	await inPlace("remove", chat);
	await as(pi.owner, async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "rename")!;
		await place.setName({ name: "Storefront" }, ctx);
	});
	const before = chat;
	// Pressed twice: the second waits for the first one's, or finds it there.
	const pressed = await Promise.allSettled([newChat(), newChat()]);
	assert.ok(pressed.some(({ status }) => status === "fulfilled"));
	for (const each of pressed) if (each.status === "rejected") assert.match(String(each.reason), /has its chat/);
	assert.deepEqual(await names(), ["One", "Storefront"]);
	chat = (await pi.summaryOf(captain))!.session!;
	assert.notEqual(chat, before);
	// It directs the crew it finds, and hears of it.
	assert.deepEqual(
		(await list()).crew.map(({ session }) => session),
		[member],
	);
	await start("Two", quick);
	await eventually("the report", async () => (await pi.transcript(chat)).includes("Checked."));
	assert.match(await pi.transcript(chat), /You are a captain/);
});

/** Has crew session `session` run once; `requestId` names the run. */
const go = (session: SessionId, requestId = "go") =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text: "Go", author, requestId }, ctx);
	});

/** A crew session a person made, with `answers` for its runs. */
const crewOfPerson = async (name: string, ...answers: string[]) =>
	pi.makeSession(captain, name, { model: await pi.model(name, answers) });

const firstKept = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).firstHeld({ captain }, ctx));

/** Waits until session `session` ended a run, and its report had time to get to the server. */
async function reportOf(session: SessionId, answer: string) {
	await eventually(`the answer ${answer}`, async () => (await pi.transcript(session)).includes(answer));
	await new Promise((done) => setTimeout(done, 700));
}

/** Where each of `texts` stands in `said`; fails unless each is there once. */
function placesOf(said: string, texts: readonly string[]): number[] {
	for (const text of texts) assert.equal(said.split(text).length, 2, `${text} once in ${said.slice(-3000)}`);
	return texts.map((text) => said.indexOf(text));
}

it("keeps the reports that come while its chat is archived, and gives them to it in order once restored", async () => {
	const one = await crewOfPerson("One", "First news.", "Third news.");
	const two = await crewOfPerson("Two", "Second news.");
	await inPlace("archive", chat);
	await go(one);
	await reportOf(one, "First news.");
	await go(two);
	await reportOf(two, "Second news.");
	assert.match((await firstKept())?.text ?? "", /First news/);
	await pi.restart();
	await go(one, "go again");
	await reportOf(one, "Third news.");
	await inPlace("restore", chat);
	// Nobody opens the chat: what is kept goes by itself.
	await eventually("all delivered", async () => (await firstKept()) === null);
	const news = ["First news.", "Second news.", "Third news."];
	const said = await eventually("the reports in the chat", async () => {
		const text = await pi.transcript(chat);
		return news.every((each) => text.includes(each)) && text;
	});
	const places = placesOf(said, news);
	assert.deepEqual(
		places,
		places.toSorted((a, b) => a - b),
	);
	assert.match(said, /Kept for you since 20/);
	// And from now on they go to it as before.
	const three = await crewOfPerson("Three", "Fourth news.");
	await go(three);
	const after = await eventually("the next report", async () => {
		const text = await pi.transcript(chat);
		return text.includes("Fourth news.") && text;
	});
	assert.equal(after.split("Kept for you since").length, 4, "it was not kept");
});

it("gives the reports kept since its chat was deleted to the new one", async () => {
	const one = await crewOfPerson("One", "News for whoever comes.");
	await inPlace("archive", chat);
	await go(one);
	await reportOf(one, "News for whoever comes.");
	await inPlace("remove", chat);
	const two = await crewOfPerson("Two", "Later news.");
	await go(two);
	await reportOf(two, "Later news.");
	await newChat();
	await eventually("all delivered", async () => (await firstKept()) === null);
	chat = (await pi.summaryOf(captain))!.session!;
	const said = await eventually("the reports in the new chat", async () => {
		const text = await pi.transcript(chat);
		return text.includes("Later news.") && text;
	});
	const [first, second] = placesOf(said, ["News for whoever comes.", "Later news."]);
	assert.ok(first! < second!);
	assert.match(said, /You are a captain/);
});

it("still delivers what it keeps after the captain itself was archived and restored", async () => {
	const one = await crewOfPerson("One", "Old news.");
	await inPlace("archive", chat);
	await go(one);
	await reportOf(one, "Old news.");
	const wholeCaptain = (archived: boolean) =>
		as(pi.owner, async (ctx) => {
			const move = withTicks(await ctx.get(Workspace, { workspace: pi.root }), "move")!;
			await move.archiveWorkspace({ workspace: captain, archived }, ctx);
		});
	await wholeCaptain(true);
	await new Promise((done) => setTimeout(done, 1_500));
	await wholeCaptain(false);
	assert.match((await firstKept())?.text ?? "", /Old news/);
	await inPlace("restore", chat);
	await eventually("the report", async () => (await pi.transcript(chat)).includes("Old news."), 80);
});
