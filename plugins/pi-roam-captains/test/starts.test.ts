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
import { CrewKind, CrewKindV2, type Role } from "../contract.ts";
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

it("goes on serving a session still on the version before", async () => {
	await as(agentOf(chat), async (ctx) => {
		const crew = withTicks(await ctx.get(CrewKindV2.contract, await crewThing(chat, ctx)), "work")!;
		const { session } = await crew.start({ name: "One", brief: "Go", model: busy }, ctx);
		const [member, ...others] = (await crew.list({}, ctx)).crew;
		assert.deepEqual(others, []);
		assert.equal(member!.session, session);
		assert.equal(member!.state, "working");
	});
});
