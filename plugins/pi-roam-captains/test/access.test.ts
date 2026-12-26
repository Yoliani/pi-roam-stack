// A captain's access outside its place, on a real server with real workers: who may give it and who may not, what ends
// it, and what the captain does with it. A person's browser is a client signed in as them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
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
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { type AccessWish, Captain, CrewKindV6 } from "../contract.ts";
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

/** Gives the captain access as a person's browser does: allowed by the server, then set by them. */
const give = async (role: AccessWish["role"], places: WorkspaceId[], who: PiRoamPrincipal = pi.owner) => {
	await edit((crew, ctx) => crew.allowAccess({ wish: { role, places } }, ctx), who);
	for (const place of places) await share(who, place, agents(chat), role);
};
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
	assert.deepEqual(await access(), { given: [], waiting: [], byHand: [], others: [], above: [], ended: "" });
	await give("editor", [pi.root]);
	assert.deepEqual(await roleAt(pi.root), ["editor", "person"]);
	assert.deepEqual([await isPrivate(captain), await isPrivate(chat)], [true, true]);
	const now = await access();
	assert.deepEqual([now.given, now.waiting, now.byHand], [[{ place: pi.root, role: "editor" }], [], []]);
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
		edit((crew, ctx) => crew.allowAccess({ wish: { role, places } }, ctx), who);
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
	assert.deepEqual(await edit((crew, ctx) => crew.wished({}, ctx)), { wish: null });
	assert.deepEqual([await roleAt(pi.root), (await access()).given], [null, []]);
});

it("keeps what a person chose at the make for them alone, once", async () => {
	const wish = { role: "editor" as const, places: [pi.root] };
	captain = await pi.makeCaptain("New", { location: pi.at(), access: wish });
	chat = await chatNow();
	assert.equal(await isPrivate(captain), true, "from its first commit on");
	const root = await named("Root", [pi.root], "admin");
	const wished = (who: PiRoamPrincipal) => edit((crew, ctx) => crew.wished({}, ctx), who);
	assert.deepEqual(await wished(root), { wish: null });
	assert.equal(await roleAt(pi.root), null, "the make itself gives nothing");
	assert.deepEqual(await wished(pi.owner), { wish });
	assert.deepEqual(await wished(pi.owner), { wish: null });
});

it("names who else could steer the captain, wherever they were let in, and gives nothing", async () => {
	const crew = await pi.makeSession(captain, "Helper", {});
	const allow = () => edit((c, ctx) => c.allowAccess({ wish: { role: "editor", places: [pi.root] } }, ctx));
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
	// Past the 15 s a browser may take to set a role, before and after the end: it stays known while its project is away.
	for (const [why, seconds, stop] of [
		["taken", 1, () => edit((crew, ctx) => crew.endAccess({}, ctx))],
		["others:Ben", 21, () => share(pi.owner, captain, party, "viewer")],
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

it("leaves a role given under Share right after the access was taken back", async () => {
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
