// A captain's access outside its place, on a real server with real workers: who may give it and who may not, what ends
// it, and what the captain does with it. A person's browser is a client signed in as them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Context,
	type Ctx,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	RequestInbox,
	type SessionId,
	ShareList,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { makeThing, makeWorkspace, People, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { type As, endAll, give as giveAs } from "../access.ts";
import { type AccessWish, Captain, CrewKindV6 } from "../contract.ts";
import type { Led } from "../starts.ts";
import { onSteerers } from "../steerers.ts";
import { CaptainStore } from "../store.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

type Ticks = Required<Reference<typeof Workspace>>;
type Party = Parameters<Ticks["setRole"]>[0]["party"];
type Role = "viewer" | "participant" | "editor" | "admin";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;
let project: WorkspaceId;

const chatNow = () => eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
const captainWith = async (script: string[]) => {
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", script) });
	chat = await chatNow();
};
const make = (Kind: typeof Project, name: string, input: object, workspace = pi.root) =>
	pi.asServer(async (ctx) => {
		const by = { kind: "person", person: pi.owner.person } as const;
		return (await makeWorkspace(await ctx.get(Things, {}), Kind, { workspace, name, input: input as never, by }, ctx))
			.workspace;
	});
beforeEach(async () => {
	pi = await testPi();
	await captainWith(["Noted.", "Noted.", "Noted.", "Noted."]);
	project = await make(Project, "Webshop", {
		folder: pi.folder,
		model: await pi.model("Shop", ["Shop's answer.", "More."]),
	});
});
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;
const agents = (session: SessionId) => ({ kind: "agent", session }) as const;
const people = (who: PersonId) => ({ kind: "person", person: who }) as const;

const at = <T>(who: PiRoamPrincipal, place: WorkspaceId, act: (at: Ticks, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	pi
		.server()
		.client(who, context)
		.then((link) =>
			link.root(async (ctx) => act((await ctx.get(Workspace, { workspace: place })) as Ticks, ctx), context),
		);
const share = (who: PiRoamPrincipal, place: WorkspaceId, party: Party, role: Role) =>
	at(who, place, (there, ctx) => {
		if (withTicks(there, "share") === undefined) throw new Error("no Share there");
		return there.setRole({ party, role }, ctx);
	});
const edit = <T>(act: (crew: Edit, ctx: Ctx<PiRoamPrincipal>) => Promise<T>, who: PiRoamPrincipal = pi.owner) =>
	onCrew(pi, who, captain, (crew, ctx) => act(withTicks(crew, "edit")!, ctx));
type Edit = NonNullable<ReturnType<typeof editOf>>;
const editOf = (crew: Parameters<Parameters<typeof onCrew>[3]>[0]) => withTicks(crew, "edit");

/** Gives the captain access as its page does: one call. */
const give = (role: AccessWish["role"], places: WorkspaceId[], who: PiRoamPrincipal = pi.owner) =>
	edit((crew, ctx) => crew.giveAccess({ wish: { role, places } }, ctx), who);
const access = () => edit((crew, ctx) => crew.access({}, ctx));

/** The role the agents of `session` were given right at `place`, and by whom. */
const roleAt = (place: WorkspaceId, session = chat) =>
	pi.asServer(async (ctx) => {
		const list = await ctx.get(ShareList, { workspace: place, thing: "" } as never);
		const row = (await until(list.list, () => true, ctx)).rows.find(
			({ party, rowHere }) => rowHere && party.kind === "agent" && party.session === session,
		);
		return row === undefined ? null : [row.role, row.by.kind];
	});
const ticksOn = (place: WorkspaceId, session: SessionId) =>
	pi.asServer(async (ctx) => {
		const key = callerKeyOf(agents(session));
		return (await (await ctx.get(Things, {})).answerOf({ workspace: place, thing: place, callerKey: key }, ctx))
			?.ticks;
	});
const isPrivate = (place: WorkspaceId) =>
	pi.asServer(async (ctx) => {
		const info = await until((await ctx.get(Workspace, { workspace: place })).info, () => true, ctx);
		return info.present && info.private;
	});
const say = (session: SessionId, text: string) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	});
const told = (words: string) =>
	eventually(words, async () => {
		const text = await pi.transcript(chat);
		return text.includes(words) && text;
	});
const gone = (place = pi.root, session = chat) =>
	eventually("the role gone", async () => (await roleAt(place, session)) === null, 10);
const named = async (name: string, place: WorkspaceId[], role: Role) =>
	person(pi.server(), { name, in: place, role }, context);

it("gives the role a person chose as them, and lets nobody else in", async () => {
	assert.deepEqual(await access(), {
		given: [],
		away: [],
		byHand: [],
		others: [],
		editors: [],
		above: [],
		ended: "",
		wish: null,
	});
	await give("editor", [pi.root]);
	assert.deepEqual(await roleAt(pi.root), ["editor", "person"]);
	assert.deepEqual([await isPrivate(captain), await isPrivate(chat)], [true, true]);
	const now = await access();
	assert.deepEqual([now.given, now.away, now.byHand], [[{ place: pi.root, role: "editor" }], [], []]);
	// Nobody else gains by it: not its crew, not an ordinary session.
	const crew = await pi.makeSession(captain, "Helper", {});
	const other = await pi.makeSession(project, "Ordinary", {});
	assert.equal(await ticksOn(pi.root, crew), undefined);
	assert.equal(await ticksOn(pi.root, other), undefined);
	assert.equal((await ticksOn(pi.root, chat))?.includes("share"), false, "an Editor gives nobody a role");
});

it("lets nobody give what they are no Admin of, and no agent give any", async () => {
	const ed = await named("Ed", [pi.root], "editor");
	const allow = (who: PiRoamPrincipal, places: WorkspaceId[], role: AccessWish["role"] = "editor") =>
		edit((crew, ctx) => crew.giveAccess({ wish: { role, places } }, ctx), who);
	await assert.rejects(allow(ed, [pi.root]), /only what you are an Admin of/);
	// An Admin of a project gives that project, not more; and only for a captain whose place they may close.
	const ada = await named("Ada", [project], "admin");
	await share(pi.owner, captain, people(ada.person), "editor");
	await assert.rejects(allow(ada, [pi.root]), /only what you are an Admin of/);
	await assert.rejects(allow(ada, [project]), /takes Admin there/);
	assert.deepEqual([await roleAt(pi.root), await roleAt(project), await isPrivate(captain)], [null, null, false]);
	for (const role of ["editor", "admin"] as const) {
		await share(pi.owner, captain, agents(chat), role);
		await onCrew(pi, agentOf(chat), chat, async (crew) => assert.equal(editOf(crew), undefined));
	}
	await assert.rejects(allow(pi.owner, [captain]), /access is given at a project or a place/);
});

it("gives a captain an agent made nothing, whatever its make asks for", async () => {
	const maker = await pi.makeSession(pi.root, "Maker", {});
	await share(pi.owner, pi.root, agents(maker), "admin");
	const makeAs = (input: object) =>
		at(agentOf(maker), pi.root, (there, ctx) =>
			there.makeWorkspace({ kind: Captain.name, name: "Made", input: input as never }, ctx),
		);
	await assert.rejects(
		makeAs({ access: { role: "editor", places: [pi.root] } }),
		/only a person gives a captain access/,
	);
	captain = (await makeAs({})).workspace;
	chat = await chatNow();
	assert.deepEqual([await roleAt(pi.root), (await access()).given, (await access()).wish], [null, [], null]);
});

it("keeps what a person chose at the make, for them alone, until it is given or turned down", async () => {
	const wish = { role: "editor" as const, places: [pi.root] };
	const wished = async (who: PiRoamPrincipal = pi.owner) =>
		(await edit((crew, ctx) => crew.access({}, ctx), who)).wish;
	for (const end of ["given", "turned down"] as const) {
		captain = await pi.makeCaptain(end, { location: pi.at(), access: wish });
		chat = await chatNow();
		assert.equal(await isPrivate(captain), true, "from its first commit on");
		assert.equal(await roleAt(pi.root), null, "the make itself gives nothing");
		// Asked for and the page closed: it is there the next time too.
		for (const _again of [1, 2]) assert.deepEqual(await wished(), { access: wish, isNew: true });
		const ben = await named("Ben", [captain], "viewer");
		await assert.rejects(give("editor", [pi.root]), /Ben/);
		assert.deepEqual(await wished(), { access: wish, isNew: true }, "refused, it stays unfinished");
		await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben.person) }, ctx));
		if (end === "given") await give("editor", [pi.root]);
		else await edit((crew, ctx) => crew.endAccess({}, ctx));
		assert.deepEqual([await wished(), (await roleAt(pi.root)) !== null], [null, end === "given"]);
	}
	captain = await pi.makeCaptain("Another's", { location: pi.at(), access: wish });
	chat = await chatNow();
	assert.equal(await wished(await named("Root", [pi.root], "admin")), null);
});

/** Whether every role the captain has is known as given here: none stands that nobody looks after. */
const isTracked = async () => {
	const { given, byHand } = await access();
	assert.deepEqual(byHand, [], "a role nobody looks after");
	assert.equal(
		await roleAt(pi.root).then((role) => role !== null),
		given.some(({ place }) => place === pi.root),
	);
	assert.equal(
		await roleAt(project).then((role) => role !== null),
		given.some(({ place }) => place === project),
	);
	return given.length;
};

it("leaves no role behind, however two pages give, narrow and take back at once", async () => {
	const back = () => edit((crew, ctx) => crew.endAccess({}, ctx));
	for (let round = 0; round < 12; round++) {
		const acts = [() => give("editor", [pi.root, project]), () => give("editor", [project]), back];
		// Each order, and a little apart.
		const order = [acts[round % 3]!, acts[(round + 1) % 3]!, acts[(round + (round % 2) + 1) % 3]!];
		await Promise.all(
			order.map(async (act, index) => {
				await new Promise((done) => setTimeout(done, (index * round) % 7));
				await act();
			}),
		);
		await isTracked();
	}
	await Promise.all([give("editor", [pi.root]), back()]);
	await back();
	assert.equal(await isTracked(), 0);
});

// One each: the turns are those of this process's copy of `access.ts`, and the server's own looks only from the first
// access on.
for (const then of ["taken back", "narrowed"] as const)
	it(`has access that is ${then} wait for a giving that is held up right before its role is set`, async () => {
		const link = await pi.server().client(pi.owner, context);
		const led = () =>
			pi.asServer(async (ctx) => (await (await ctx.get(CaptainStore, {})).of({ captain }, ctx)) as Led);
		const everywhere = { role: "editor" as const, places: [pi.root, project] };
		const giving = async (wish: AccessWish, as: As) =>
			pi.asServer(async (ctx) => giveAs(await led(), wish, pi.owner.person, as, ctx));
		const own: As = (act) => link.root(act, context);
		const held = Promise.withResolvers<void>();
		const reached = Promise.withResolvers<void>();
		let step = 0;
		const slow = giving(everywhere, async (act) => {
			// First the place is made Private, then come the roles.
			if (++step === 2) {
				reached.resolve();
				await held.promise;
			}
			return own(act);
		});
		await reached.promise;
		const second =
			then === "narrowed"
				? giving({ role: "editor", places: [project] }, own)
				: pi.asServer((ctx) => endAll(captain, "taken", ctx));
		await new Promise((done) => setTimeout(done, 300));
		held.resolve();
		await Promise.all([slow, second]);
		assert.deepEqual([await roleAt(pi.root), (await roleAt(project)) !== null], [null, then === "narrowed"], then);
		assert.equal(await isTracked(), then === "narrowed" ? 1 : 0);
	});

it("gives all or knows of what it gave when the page goes away in the middle", async () => {
	for (const after of [0, 1, 2, 4, 8, 16]) {
		const link = await pi.server().client(pi.owner, context);
		const asking = onCrew({ server: () => ({ client: async () => link }) } as never, pi.owner, captain, (crew, ctx) =>
			withTicks(crew, "edit")!.giveAccess({ wish: { role: "editor", places: [pi.root, project] } }, ctx),
		).catch(() => undefined);
		await new Promise((done) => setTimeout(done, after));
		await link.close(context);
		await asking;
		await new Promise((done) => setTimeout(done, 300));
		assert.ok([0, 2].includes(await isTracked()));
		await edit((crew, ctx) => crew.endAccess({}, ctx));
		assert.equal(await isTracked(), 0);
	}
});

it("names who else could steer the captain, wherever they were let in, and gives nothing", async () => {
	const crew = await pi.makeSession(captain, "Helper", {});
	const allow = () => edit((c, ctx) => c.giveAccess({ wish: { role: "editor", places: [pi.root] } }, ctx));
	const ben = await named("Ben", [captain], "viewer");
	await assert.rejects(allow(), /others could steer this captain: Ben/);
	await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben.person) }, ctx));
	await share(pi.owner, crew, people(ben.person), "participant");
	await assert.rejects(allow(), /steer this captain: Ben/, "in a crew session");
	await at(pi.owner, crew, (there, ctx) => there.unsetRole({ party: people(ben.person) }, ctx));
	const { rules } = (await pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).of({ captain }, ctx)))!.files!;
	await at(pi.owner, captain, (there, ctx) =>
		there.setRole({ party: people(ben.person), role: "participant", thing: rules }, ctx),
	);
	await assert.rejects(allow(), /steer this captain: Ben/, "on its rules alone");
	assert.equal(await roleAt(pi.root), null);
	assert.deepEqual((await access()).others, ["Ben"]);
	await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben.person), thing: rules }, ctx));
	await named("Root", [pi.root], "admin");
	await give("editor", [pi.root]);
	assert.deepEqual((await access()).above, ["Root"], "who can't be shut out is named");
});

it("takes the role back by itself once somebody is let in, wherever that is", async () => {
	const ben = await named("Ben", [], "viewer");
	const crew = await pi.makeSession(captain, "Helper", {});
	const { rules } = (await pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).of({ captain }, ctx)))!.files!;
	const party = people(ben.person);
	const onRules = { party, thing: rules } as const;
	for (const [where, enter, leave] of [
		["its place", () => share(pi.owner, captain, party, "viewer"), { place: captain, row: { party } }],
		["a crew session", () => share(pi.owner, crew, party, "participant"), { place: crew, row: { party } }],
		["its chat", () => share(pi.owner, chat, party, "participant"), { place: chat, row: { party } }],
		[
			"its rules alone",
			() => at(pi.owner, captain, (there, ctx) => there.setRole({ ...onRules, role: "participant" }, ctx)),
			{ place: captain, row: onRules },
		],
	] as const) {
		await give("editor", [pi.root, project]);
		assert.notEqual(await roleAt(pi.root), null, where);
		// The look every five seconds was just now: what answers within two is the watch.
		await new Promise((done) => setTimeout(done, 700));
		const since = performance.now();
		await enter();
		await gone();
		await gone(project);
		assert.ok(performance.now() - since < 2_000, `${where}: ${performance.now() - since} ms`);
		assert.equal((await access()).ended, "others:Ben", where);
		await at(pi.owner, leave.place, (there, ctx) => there.unsetRole(leave.row, ctx));
		assert.equal(await roleAt(pi.root), null, "it doesn't come back by itself");
	}
	await give("editor", [pi.root]);
	await at(pi.owner, captain, (there, ctx) => there.setPrivate({ private: false }, ctx));
	await gone();
	assert.equal((await access()).ended, "open");
});

/** Access as stored and given while nobody looks after it, with Ben let in: what a stop at that moment leaves. */
const unattended = async () => {
	const { person: ben } = await named("Ben", [captain], "participant");
	await pi.asServer(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		const { crew } = (await store.of({ captain }, ctx))!;
		await at(pi.owner, captain, (there, own) => there.setPrivate({ private: true }, own));
		const row = { captain, crew, session: chat, person: pi.owner.person, role: "editor" as const, at: epochNow() };
		await store.allowAccess({ ...row, places: [pi.root] }, ctx);
	});
	await share(pi.owner, pi.root, agents(chat), "editor");
	return ben;
};

it("takes it back at the server's start when somebody was let in as it stopped", async () => {
	await unattended();
	assert.deepEqual(await roleAt(pi.root), ["editor", "person"]);
	await pi.restart();
	await gone();
});

it("lets the captain do nothing with it from the moment somebody is let in", async () => {
	const remove = `return await tools.pi__things__workspace__remove({ workspace: "${project}" })`;
	await captainWith([callAnswer("codemode", { code: remove }), "I stopped."]);
	await unattended();
	await say(chat, "Tidy up");
	const said = await told("I stopped.");
	assert.match(said, /your access outside your place was just taken back/);
	assert.notEqual(await ticksOn(project, chat), "gone");
	assert.ok(
		(await at(pi.owner, pi.root, async (there, ctx) => (await until(there.children, () => true, ctx)).rows)).some(
			(row) => row.workspace === project,
		),
	);
	assert.equal(await roleAt(pi.root), null);
});

it("shows a role someone gave under Share, and neither removes nor changes it by itself", async () => {
	await share(pi.owner, project, agents(chat), "viewer");
	assert.deepEqual((await access()).byHand, [{ place: project, role: "viewer" }]);
	await assert.rejects(give("editor", [project]), /under Share/);
	assert.deepEqual(await roleAt(project), ["viewer", "person"]);
	await give("editor", [pi.root]);
	const ben = await named("Ben", [captain], "viewer");
	await gone();
	assert.deepEqual(await roleAt(project), ["viewer", "person"], "not what was given by hand");
	await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben.person) }, ctx));
	// One given here and changed under Share is that person's from then on.
	await give("editor", [pi.root]);
	await share(pi.owner, pi.root, agents(chat), "participant");
	assert.deepEqual((await access()).byHand.length, 2);
	await share(pi.owner, captain, people(ben.person), "viewer");
	await new Promise((done) => setTimeout(done, 1_000));
	assert.deepEqual(await roleAt(pi.root), ["participant", "person"]);
});

it("changes what was given and takes it back", async () => {
	const docs = await make(Project, "Docs", { folder: pi.folder });
	await give("editor", [project, docs]);
	await give("admin", [docs]);
	assert.deepEqual([await roleAt(project), await roleAt(docs)], [null, ["admin", "person"]]);
	assert.deepEqual((await access()).given, [{ place: docs, role: "admin" }]);
	await edit((crew, ctx) => crew.endAccess({}, ctx));
	assert.equal(await roleAt(docs), null);
	assert.deepEqual([(await access()).given, (await access()).ended], [[], "taken"]);
});

it("leaves no role behind with a chat that is moved out, replaced or removed, nor gives the new one any", async () => {
	await give("editor", [pi.root]);
	const old = chat;
	await at(pi.owner, captain, (there, ctx) => there.moveWorkspace({ workspace: old, to: project }, ctx));
	await gone();
	await edit((crew, ctx) => crew.newChat({}, ctx));
	chat = (await pi.summaryOf(captain))!.session!;
	assert.notEqual(chat, old);
	assert.deepEqual([await roleAt(pi.root, old), await roleAt(pi.root)], [null, null]);
	assert.deepEqual((await access()).given, []);
	await give("editor", [pi.root]);
	await at(pi.owner, captain, (there, ctx) => there.removeWorkspace({ workspace: chat }, ctx));
	await gone();
	await edit((crew, ctx) => crew.newChat({}, ctx));
	chat = (await pi.summaryOf(captain))!.session!;
	assert.equal(await roleAt(pi.root), null);
	await give("editor", [pi.root]);
	await at(pi.owner, pi.root, (there, ctx) => there.removeWorkspace({ workspace: captain }, ctx));
	await gone();
	const left = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).accessOf({ captain }, ctx));
	await eventually("nothing stored", async () => (await left()).length === 0);
});

const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) =>
	at(pi.owner, parent, (there, ctx) => there.archiveWorkspace({ workspace, archived }, ctx));
it("brings no role back with a project that was archived as the access ended", async () => {
	const { person: ben } = await named("Ben", [], "viewer");
	const party = people(ben);
	// Longer than a few looks, before and after the end: it stays known while its project is away.
	for (const [why, seconds, stop] of [
		["taken", 1, () => edit((crew, ctx) => crew.endAccess({}, ctx))],
		["others:Ben", 11, () => share(pi.owner, captain, party, "viewer")],
	] as const) {
		await give("editor", [project]);
		await archive(pi.root, project, true);
		await new Promise((done) => setTimeout(done, seconds * 1_000));
		await stop();
		await eventually("its end", async () => (await access()).ended === why, 10);
		await new Promise((done) => setTimeout(done, seconds * 1_000));
		await archive(pi.root, project, false);
		await gone(project);
		await new Promise((done) => setTimeout(done, 500));
		assert.equal(await roleAt(project), null, why);
		await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party }, ctx)).catch(() => undefined);
	}
});

it("brings no role back with a chat that was archived as the access ended", async () => {
	await give("editor", [pi.root]);
	await archive(captain, chat, true);
	await edit((crew, ctx) => crew.endAccess({}, ctx));
	await new Promise((done) => setTimeout(done, 1_000));
	await archive(captain, chat, false);
	await gone();
	assert.equal(await roleAt(pi.root), null);
});

it("leaves a role given under Share right after the access was taken back or ended by itself", async () => {
	await give("editor", [project]);
	const { person: ben } = await named("Ben", [captain], "viewer");
	await gone(project);
	await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben) }, ctx));
	await give("editor", [project]);
	await edit((crew, ctx) => crew.endAccess({}, ctx));
	await share(pi.owner, project, agents(chat), "editor");
	await new Promise((done) => setTimeout(done, 6_000));
	assert.deepEqual(await roleAt(project), ["editor", "person"]);
	assert.deepEqual((await access()).byHand, [{ place: project, role: "editor" }]);
});

it("keeps the access of a captain that is archived and restored", async () => {
	await give("editor", [pi.root]);
	const archive = (archived: boolean) =>
		at(pi.owner, pi.root, (there, ctx) => there.archiveWorkspace({ workspace: captain, archived }, ctx));
	await archive(true);
	await new Promise((done) => setTimeout(done, 1_500));
	await archive(false);
	await new Promise((done) => setTimeout(done, 1_500));
	assert.deepEqual(await roleAt(pi.root), ["editor", "person"]);
});

const inShop = async (place = project) => (await pi.sessionsIn(place)).map(({ name }) => name);
const offer = (args: object) =>
	callAnswer("codemode", { code: `return await tools.edgardo__captains__crew__offer(${JSON.stringify(args)})` });
const cards = async () => {
	const link = await pi.server().client(pi.owner, context);
	return link.root(
		async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows.length,
		context,
	);
};

it("starts a session in the project a person named, with its folder and model, and hears of it", async () => {
	await captainWith([
		offer({ name: "Fix login", brief: "Fix the login.", project: "webshop", wants: "project" }),
		"It runs.",
		"Heard.",
	]);
	await give("editor", [pi.root]);
	await say(chat, "Start a session in webshop");
	const said = await told("Shop's answer.");
	assert.match(said, /This project session's report/);
	assert.deepEqual([await inShop(), await cards()], [["Fix login"], 0]);
	const { session } = (await pi.sessionsIn(project))[0]!;
	assert.match(await pi.transcript(session), /Fix the login\./);
	const list = await onCrew(pi, agentOf(chat), chat, (crew, ctx) => withTicks(crew, "work")!.list({}, ctx));
	assert.deepEqual([list.crew, list.followed.map(({ name }) => name)], [[], ["Fix login"]]);
	// Once the role is gone, so is what it let it follow.
	await edit((crew, ctx) => crew.endAccess({}, ctx));
	const after = await onCrew(pi, agentOf(chat), chat, (crew, ctx) => withTicks(crew, "work")!.list({}, ctx));
	assert.deepEqual(after.followed, []);
});

it("shows the card where the role isn't enough or it isn't clear, and leaves nothing behind", async () => {
	const fenced = await make(Project, "Fenced", { folder: pi.folder });
	await pi.asServer(async (ctx) => {
		const by = { kind: "person", person: pi.owner.person } as const;
		const input = { disabled: [] };
		await makeThing(
			await ctx.get(Things, {}),
			MessagesKind,
			{ workspace: fenced, name: "Agent to agent", input, by },
			ctx,
		);
	});
	await make(Project, "Twin", { folder: pi.folder });
	await make(Project, "Twin", { folder: pi.folder });
	const ask = (more: object) => offer({ name: "S", brief: "Go.", ...more });
	await captainWith([
		ask({ project: "Fenced", wants: "project" }),
		"Card one.",
		ask({ project: "Twin", wants: "project" }),
		"Card two.",
		ask({ project: "Webshop" }),
		"Card three.",
	]);
	await give("editor", [pi.root]);
	for (const [index, words] of ["Card one.", "Card two.", "Card three."].entries()) {
		await say(chat, `Ask ${index}`);
		await told(words);
		assert.equal(await cards(), index + 1, words);
	}
	assert.deepEqual([await inShop(fenced), await inShop()], [[], []]);
	const archived = await pi.asServer(
		async (ctx) => (await until((await ctx.get(Workspace, { workspace: fenced })).children, () => true, ctx)).rows,
	);
	assert.deepEqual(archived, []);
});

it("shows the card without a role", async () => {
	await captainWith([offer({ name: "S", brief: "Go.", project: "Webshop", wants: "project" }), "A card."]);
	await say(chat, "Start one");
	await told("A card.");
	assert.deepEqual([await cards(), await inShop()], [1, []]);
});

it("finds and reads the sessions its role reaches by project, name and state, and no others", async () => {
	const login = await pi.makeSession(project, "Fix login", {});
	await pi.makeSession(project, "Other work", {});
	await pi.makeSession(pi.root, "Weekly", {});
	await pi.makeSession(project, "Hidden login", { shared: false });
	await say(login, "Go");
	const find = (look: object) =>
		`(await tools.edgardo__captains__crew__find(${JSON.stringify(look)})).sessions.map((s) => s.name + "@" + s.project + ":" + s.state)`;
	const code = `const by = [${find({ project: "shop", name: "LOGIN" })}, ${find({ state: "working" })}, ${find({ name: "weekly" })}];
		const [{ session }] = (await tools.edgardo__captains__crew__find({ name: "fix login" })).sessions;
		const { entries } = await tools.edgardo__captains__crew__transcript({ session });
		return JSON.stringify(by) + entries[0].text`;
	await captainWith([callAnswer("codemode", { code }), "Found."]);
	await eventually("its answer", async () => (await pi.transcript(login)).includes("Shop's answer."));
	await give("editor", [pi.root]);
	await say(chat, "What is up?");
	const said = (await told("Found.")).replaceAll("\\", "");
	assert.match(said, /\[\["Fix login@Webshop:idle"\],\[\],\["Weekly@Root:idle"\]\]Shop's answer\./);
	assert.match(said, /Never start a session only to read/);
});

it("goes on serving a session still on version 6", async () => {
	await onCrew(pi, agentOf(chat), chat, async (_crew, ctx, where) => {
		const old = withTicks(await ctx.get(CrewKindV6.contract, where), "work")!;
		assert.equal((await old.list({}, ctx)).limit, 4);
	});
});

const instructions = (workspace: WorkspaceId, name: string, by: PersonId = pi.owner.person) =>
	pi.asServer(async (ctx) => {
		const made = { workspace, name, input: { text: "Be brief." }, by: people(by) } as const;
		return (await makeThing(await ctx.get(Things, {}), InstructionsKind, made, ctx)).thing;
	});
const allowed = () => edit((c, ctx) => c.giveAccess({ wish: { role: "editor", places: [pi.root] } }, ctx));
const onThing = (place: WorkspaceId, thing: ThingId, party: Party, role: Role) =>
	at(pi.owner, place, (there, ctx) => there.setRole({ party, role, thing }, ctx));
const offThing = (place: WorkspaceId, thing: ThingId, party: Party) =>
	at(pi.owner, place, (there, ctx) => there.unsetRole({ party, thing }, ctx));

it("counts a role on what is in its chat or a crew session, when giving and while it stands", async () => {
	const { person: ben } = await named("Ben", [], "viewer");
	const party = people(ben);
	const crew = await pi.makeSession(captain, "Helper", {});
	for (const place of [chat, crew] as WorkspaceId[]) {
		const thing = await instructions(place, "House rules");
		await onThing(place, thing, party, "editor");
		await assert.rejects(allowed(), /others could steer this captain: Ben/);
		assert.equal(await roleAt(pi.root), null);
		await offThing(place, thing, party);
		await give("editor", [pi.root]);
		const since = performance.now();
		await onThing(place, thing, party, "editor");
		await gone();
		assert.ok(performance.now() - since < 2_000, `${performance.now() - since} ms`);
		assert.equal((await access()).ended, "others:Ben");
		await offThing(place, thing, party);
		// One made while the access stands, and shared at once.
		await give("editor", [pi.root]);
		const later = await instructions(place, "Later");
		await onThing(place, later, party, "viewer");
		await gone();
		await offThing(place, later, party);
	}
});

it("counts who can use an invite link to a thing in its chat once they used it", async () => {
	const thing = await instructions(chat, "House rules");
	await give("editor", [pi.root]);
	const { url } = await at(pi.owner, chat, (there, ctx) => there.invite({ target: { thing }, role: "editor" }, ctx));
	await new Promise((done) => setTimeout(done, 500));
	assert.notEqual(await roleAt(pi.root), null, "an open link alone is nobody yet");
	await pi.asServer(async (ctx) => {
		// Cast: the link is what comes after the invite's address.
		const link = new URL(url, "http://pi").hash.slice(1) || new URL(url, "http://pi").pathname.split("/").at(-1);
		const joined = await (await ctx.get(People, {})).redeemInvite({ link: link as never, name: "Ben" }, ctx);
		assert.equal(joined.kind, "made", url);
	});
	await gone();
	assert.equal((await access()).ended, "others:Ben");
});

it("counts a role in places below its own at any depth", async () => {
	const inner = await make(Project, "Inner", { folder: pi.folder }, captain);
	const deep = await pi.makeSession(inner, "Deep", {});
	const { person: ben } = await named("Ben", [deep], "participant");
	await assert.rejects(allowed(), /others could steer this captain: Ben/);
	await at(pi.owner, deep, (there, ctx) => there.unsetRole({ party: people(ben) }, ctx));
	await give("editor", [pi.root]);
	const thing = await instructions(deep, "Deep rules");
	await onThing(deep, thing, people(ben), "editor");
	await gone();
	assert.equal((await access()).ended, "others:Ben");
});

it("gives nothing while someone who is no Admin can change what reaches its prompt from above", async () => {
	const { person: eve } = await named("Eve", [pi.root], "editor");
	await assert.rejects(allowed(), /from above: Eve/);
	assert.deepEqual([await roleAt(pi.root), (await access()).editors], [null, ["Eve"]]);
	await at(pi.owner, pi.root, (there, ctx) => there.setRole({ party: people(eve), role: "participant" }, ctx));
	await give("editor", [pi.root]);
	// Let in later, it ends.
	await share(pi.owner, pi.root, people(eve), "editor");
	await gone();
	assert.equal((await access()).ended, "above:Eve");
	// An Admin above can't be shut out: named, not refused.
	await share(pi.owner, pi.root, people(eve), "admin");
	await give("editor", [pi.root]);
	assert.deepEqual([(await access()).above, (await access()).editors], [["Eve"], []]);
});

it("looks at every place above it, also at one it is moved into", async () => {
	await named("Eve", [project], "editor");
	await give("editor", [pi.root]);
	assert.deepEqual((await access()).editors, []);
	const since = performance.now();
	await at(pi.owner, pi.root, (there, ctx) => there.moveWorkspace({ workspace: captain, to: project }, ctx));
	await gone();
	assert.ok(performance.now() - since < 2_000, `${performance.now() - since} ms`);
	assert.equal((await access()).ended, "above:Eve");
});

it("counts one thing above alone, also one its maker kept, but no plain document", async () => {
	const { person: eve } = await named("Eve", [pi.root], "editor");
	const hers = await instructions(pi.root, "Hers", eve);
	await share(pi.owner, pi.root, people(eve), "participant");
	await assert.rejects(allowed(), /from above: Eve/, "she is Admin of what she made");
	await offThing(pi.root, hers, people(eve));
	await give("editor", [pi.root]);
	const note = await pi.asServer(async (ctx) => {
		const made = { workspace: pi.root, name: "Note", input: { markdown: "" }, by: people(pi.owner.person) } as const;
		return (await makeThing(await ctx.get(Things, {}), DocumentKind, made, ctx)).thing;
	});
	await onThing(pi.root, note, people(eve), "editor");
	await new Promise((done) => setTimeout(done, 1_000));
	assert.notEqual(await roleAt(pi.root), null);
	await onThing(pi.root, hers, people(eve), "editor");
	await gone();
	assert.equal((await access()).ended, "above:Eve");
});

it("lets two captains of one person have access side by side", async () => {
	await give("editor", [pi.root]);
	const first = chat;
	captain = await pi.makeCaptain("Second", { location: pi.at() });
	chat = await chatNow();
	await give("editor", [pi.root]);
	await new Promise((done) => setTimeout(done, 1_000));
	assert.deepEqual(
		[await roleAt(pi.root, first), await roleAt(pi.root)],
		[
			["editor", "person"],
			["editor", "person"],
		],
	);
});

/** A giving by `who` whose step for the role is `role`: this process's own copy of the code, so it can be made to fail. */
const givingAs = async (wish: AccessWish, role: (set: () => Promise<unknown>) => Promise<unknown>, who = pi.owner) => {
	const link = await pi.server().client(who, context);
	let step = 0;
	const as: As = async (act) => {
		const run = () => link.root(act, context);
		// The first makes the place Private.
		return ++step === 1 ? run() : ((await role(run)) as Awaited<ReturnType<typeof run>>);
	};
	await pi.asServer(async (ctx) => {
		const led = (await (await ctx.get(CaptainStore, {})).of({ captain }, ctx)) as Led;
		await giveAs(led, wish, who.person, as, ctx);
	});
};
const letIn = async () => {
	const { person: ben } = await named("Ben", [captain], "viewer");
	await gone();
	assert.equal((await access()).ended, "others:Ben");
	await at(pi.owner, captain, (there, ctx) => there.unsetRole({ party: people(ben) }, ctx));
};

for (const [from, to] of [
	["editor", "admin"],
	["admin", "editor"],
] as const) {
	it(`keeps hold of the role that stands when changing ${from} to ${to} fails`, async () => {
		for (const isSet of [false, true]) {
			await give(from, [pi.root]);
			const failing = givingAs({ role: to, places: [pi.root] }, async (set) => {
				if (isSet) await set();
				throw new Error("the machine went away");
			});
			await assert.rejects(failing, /the machine went away/);
			const stands = isSet ? to : from;
			assert.deepEqual(await roleAt(pi.root), [stands, "person"]);
			const { given, byHand } = await access();
			assert.deepEqual([given, byHand], [[{ place: pi.root, role: stands }], []]);
			await letIn();
		}
	});

	it(`takes back whichever role stands after a stop at each step of changing ${from} to ${to}`, async () => {
		for (const step of ["stored", "set", "known"] as const) {
			await give(from, [pi.root]);
			if (step === "known") await give(to, [pi.root]);
			else {
				await pi.asServer(async (ctx) => {
					const store = await ctx.get(CaptainStore, {});
					const { crew } = (await store.of({ captain }, ctx))!;
					const row = { captain, crew, session: chat, person: pi.owner.person, role: to, at: epochNow() };
					await store.allowAccess({ ...row, places: [pi.root] }, ctx);
				});
				if (step === "set") await share(pi.owner, pi.root, agents(chat), to);
			}
			await pi.restart();
			const { given, byHand } = await access();
			const stands = step === "stored" ? from : to;
			assert.deepEqual([given, byHand], [[{ place: pi.root, role: stands }], []], step);
			await letIn();
		}
	});
}

it("gives nothing of several places when one of them fails, and keeps what it had", async () => {
	await give("editor", [project]);
	let count = 0;
	const failing = givingAs({ role: "admin", places: [pi.root, project] }, async (set) => {
		if (++count === 2) throw new Error("the machine went away");
		return set();
	});
	await assert.rejects(failing, /went away/);
	assert.deepEqual([await roleAt(pi.root), await roleAt(project)], [null, ["editor", "person"]]);
	assert.deepEqual((await access()).given, [{ place: project, role: "editor" }]);
});

it("keeps hold of a role that an Admin role given by hand above it hides", async () => {
	await give("editor", [project]);
	await share(pi.owner, pi.root, agents(chat), "admin");
	await new Promise((done) => setTimeout(done, 6_000));
	const now = await access();
	assert.deepEqual(now.given, [{ place: project, role: "editor" }]);
	assert.deepEqual(now.byHand, [{ place: pi.root, role: "admin" }]);
	const { person: ben } = await named("Ben", [captain], "viewer");
	await eventually("its end", async () => (await access()).ended === "others:Ben", 10);
	assert.deepEqual(await roleAt(pi.root), ["admin", "person"], "given by hand: not the plugin's to take");
	await at(pi.owner, pi.root, (there, ctx) => there.unsetRole({ party: agents(chat) }, ctx));
	await gone(project);
	void ben;
});

it("leaves a role changed under Share after a change that was cut off", async () => {
	await give("editor", [pi.root]);
	await assert.rejects(
		givingAs({ role: "admin", places: [pi.root] }, async () => {
			throw new Error("the machine went away");
		}),
	);
	await share(pi.owner, pi.root, agents(chat), "participant");
	const ben = await named("Ben", [captain], "viewer");
	await new Promise((done) => setTimeout(done, 6_000));
	assert.deepEqual(await roleAt(pi.root), ["participant", "person"]);
	void ben;
});

it("keeps hold of the role one Admin gave while another gives it again", async () => {
	const root = await named("Root", [pi.root], "admin");
	await give("editor", [pi.root]);
	await pi.asServer(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		const { crew } = (await store.of({ captain }, ctx))!;
		const row = { captain, crew, session: chat, person: root.person, role: "editor" as const, at: epochNow() };
		await store.allowAccess({ ...row, places: [pi.root] }, ctx);
	});
	await pi.restart();
	assert.deepEqual((await access()).given, [{ place: pi.root, role: "editor" }]);
	await letIn();
});

it("notices a place added after what is there was read and before it is watched", async () => {
	const scope = withCancel(context);
	let added = false;
	let looks = 0;
	const again = Promise.withResolvers<void>();
	const { host } = pi.server();
	const late = {
		root: (act: (ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>, during: Context) =>
			host.root(
				(ctx) =>
					act(
						new Proxy(ctx, {
							get: (of, name) => {
								const value = Reflect.get(of, name, of);
								if (name !== "get") return typeof value === "function" ? value.bind(of) : value;
								return async (kind: never, params: { from?: string }) => {
									// What is above is read last.
									if (params.from === "above" && !added) {
										added = true;
										await pi.makeSession(captain, "Late", {});
									}
									return of.get(kind, params as never);
								};
							},
						}),
					),
				during,
			),
	};
	const watching = onSteerers(
		late as never,
		captain,
		async () => {
			if (++looks === 2) again.resolve();
		},
		scope.context,
	).catch(() => undefined);
	const timer = setTimeout(() => again.reject(new Error("not noticed")), 3_000);
	await again.promise.finally(() => {
		clearTimeout(timer);
		scope.cancel();
	});
	await watching;
});
