// Sessions a person asks a captain for, on a real server with real workers: the captain only offers them; one started in
// a person's project is followed by that person's word alone; one in the crew keeps to the captain's limit.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type Reference,
	RequestInbox,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionControl, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { CaptainStore } from "../store.ts";
import { around, eventually, failing, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;

const captainWith = async (script: string[]) => {
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", script) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
};
beforeEach(async () => {
	pi = await testPi();
	await captainWith(["Noted.", "Noted again.", "And again."]);
});
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;

const follow = (session: SessionId, brief: string, who = pi.owner) =>
	onCrew(pi, who, captain, (crew, ctx) => withTicks(crew, "edit")!.follow({ session, brief }, ctx));

const list = () => onCrew(pi, agentOf(chat), chat, (crew, ctx) => withTicks(crew, "work")!.list({}, ctx));

const read = (session: SessionId) =>
	onCrew(pi, agentOf(chat), chat, (crew, ctx) => withTicks(crew, "work")!.transcript({ session }, ctx));

const told = (words: string) =>
	eventually(words, async () => {
		const text = await pi.transcript(chat);
		return text.includes(words) && text;
	});

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it("gives a session in a person's project its first message as theirs, and the captain its reports, once each", async () => {
	const model = await pi.model("Mine", ["The login works. Merge it?", "Merged."]);
	const session = await pi.makeSession(pi.root, "Fix login", { model });
	await follow(session, "Fix the login.");
	// Pressed again after an answer that got lost: said once.
	await follow(session, "Fix the login.");
	const said = await told("The login works. Merge it?");
	assert.match(said, /This project session's report/);
	const page = await read(session);
	assert.deepEqual(
		page.entries.map(({ from, text }) => [from, text]),
		[
			["agent", "The login works. Merge it?"],
			["person", "Fix the login."],
		],
	);
	const now = await list();
	assert.deepEqual([now.crew, now.followed.map(({ name, state }) => [name, state])], [[], [["Fix login", "idle"]]]);
	await pi.restart();
	await pause(3_000);
	assert.equal(
		(await pi.transcript(chat)).split("This project session's report").length - 1,
		1,
		"not again after a restart",
	);
	await pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text: "Yes", author, requestId: "yes" }, ctx);
	});
	await told("Merged.");
});

it("stops reading and hearing of it once the person takes it back, or is no Admin there any more", async () => {
	const model = await pi.model("Mine", ["One.", "Two."]);
	const one = await pi.makeSession(pi.root, "One", { model });
	await follow(one, "Go");
	await told("One.");
	await onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.unfollow({ session: one }, ctx));
	await assert.rejects(read(one), /no role there/);
	assert.deepEqual((await list()).followed, []);

	// Another person, Editor here and Admin of a session of theirs, until they are not.
	const ben = await person(pi.server(), { name: "Ben", in: [captain], role: "editor" }, context);
	const theirs = await pi.makeSession(pi.root, "Theirs", { model });
	const roleOf = (role: "admin" | "viewer", who: PersonId) =>
		pi
			.server()
			.client(pi.owner, context)
			.then((link) =>
				link.root(async (ctx) => {
					const place = withTicks(await ctx.get(Workspace, { workspace: theirs }), "share")!;
					await place.setRole({ party: { kind: "person", person: who }, role }, ctx);
				}, context),
			);
	await roleOf("viewer", ben.person);
	await assert.rejects(follow(theirs, "Go", ben), /only an Admin of a session/);
	await roleOf("admin", ben.person);
	await follow(theirs, "Go", ben);
	await eventually("the first message", async () => (await read(theirs)).entries.length > 0);
	await roleOf("viewer", ben.person);
	await assert.rejects(read(theirs), /no role there/);
});

it("lets no agent start or follow a session in a person's name", async () => {
	const session = await pi.makeSession(pi.root, "Elsewhere", { model: await pi.model("Other", ["ok"]) });
	await (await pi.server().client(pi.owner, context)).root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "share")!;
		await place.setRole({ party: { kind: "agent", session: chat }, role: "admin" }, ctx);
	}, context);
	await onCrew(pi, agentOf(chat), chat, async (crew) => assert.equal(withTicks(crew, "edit"), undefined));
	await assert.rejects(read(session), /no role there/);
});

it("starts one in the crew within the limit, and doesn't count those in projects", async () => {
	const busy = await pi.model("Busy", [callAnswer("bash", { command: "sleep 100" })]);
	await onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.setLimit({ limit: 1 }, ctx));
	const project = await pi.makeSession(pi.root, "In a project", { model: busy });
	await follow(project, "Go");
	const startCrew = (name: string) =>
		onCrew(pi, pi.owner, captain, (crew, ctx) =>
			withTicks(crew, "edit")!.startCrew({ name, brief: "Go", model: busy, location: pi.at() }, ctx),
		);
	await startCrew("One");
	await assert.rejects(startCrew("Two"), /your limit is 1/);
	const { crew, followed } = await list();
	assert.deepEqual([crew.map(({ name }) => name), followed.map(({ name }) => name)], [["One"], ["In a project"]]);
});

it("offers a session a person asks for instead of starting it, with the folder and project it means", async () => {
	const args = { name: "Fix login", brief: "Fix the login.", project: "Webshop", folder: pi.folder };
	await captainWith([
		callAnswer("codemode", { code: `return await tools.edgardo__captains__crew__offer(${JSON.stringify(args)})` }),
		"Pick where it goes.",
	]);
	await pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session: chat })).send(
			{ text: "Start a session", author, requestId: "s" },
			ctx,
		);
	});
	await told("Pick where it goes.");
	const link = await pi.server().client(pi.owner, context);
	const [row, ...others] = await link.root(
		async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows,
		context,
	);
	assert.deepEqual(others, []);
	const input = row!.input as {
		captain: string;
		project: string;
		wants: null;
		location: { location: { folder: string } };
	};
	assert.deepEqual(
		[input.captain, input.project, input.wants, input.location.location.folder],
		[captain, "Webshop", null, pi.folder],
	);
	assert.deepEqual(
		(await pi.sessionsIn(captain)).map(({ name }) => name),
		["Web"],
		"nothing was started",
	);
});

/** Ben, Editor at the captain, with `role` in `place`. */
const benIn = async (place: WorkspaceId, role: "admin" | "viewer") => {
	const ben = await person(pi.server(), { name: "Ben", in: [captain], role: "editor" }, context);
	await roleIn(place, ben.person, role);
	return ben;
};
const asOwner = <T>(place: WorkspaceId, tick: "share" | "move", act: (at: Workspaces, ctx: never) => Promise<T>) =>
	pi
		.server()
		.client(pi.owner, context)
		.then((link) =>
			link.root(
				async (ctx) => act(withTicks(await ctx.get(Workspace, { workspace: place }), tick) as never, ctx as never),
				context,
			),
		);
type Workspaces = Required<Reference<typeof Workspace>>;
const roleIn = (place: WorkspaceId, who: PersonId, role: "admin" | "viewer") =>
	asOwner(place, "share", (at, ctx) => at.setRole({ party: { kind: "person", person: who }, role }, ctx));
const moved = (session: SessionId, from: WorkspaceId, to: WorkspaceId) =>
	asOwner(from, "move", (at, ctx) => at.moveWorkspace({ workspace: session, to }, ctx));
const archived = (session: SessionId, from: WorkspaceId, archived: boolean) =>
	asOwner(from, "move", (at, ctx) => at.archiveWorkspace({ workspace: session, archived }, ctx));
const placeIn = (name: string) =>
	pi.asServer(async (ctx) => {
		const by = { kind: "person", person: pi.owner.person } as const;
		const made = { workspace: pi.root, name, input: { folder: pi.folder }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	});
const say = (session: SessionId, text: string) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	});

it("shows nothing of a session from the moment its approver is no Admin there, without waiting for a run", async () => {
	const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["One."]) });
	const ben = await benIn(session, "admin");
	await follow(session, "Go", ben);
	await told("One.");
	assert.deepEqual(
		(await list()).followed.map(({ name }) => name),
		["Theirs"],
	);
	await roleIn(session, ben.person, "viewer");
	assert.deepEqual((await list()).followed, []);
});

it("shows nothing of a session moved to where its approver is no Admin", async () => {
	const [theirs, ours] = [await placeIn("Theirs"), await placeIn("Ours")];
	const session = await pi.makeSession(theirs, "Fix login", { model: await pi.model("Mine", ["One."]) });
	const ben = await benIn(theirs, "admin");
	await follow(session, "Go", ben);
	await told("One.");
	await moved(session, theirs, ours);
	assert.deepEqual((await list()).followed, []);
	await assert.rejects(read(session), /no role there/);
});

it("gives the captain no report that still waited when its approver lost Admin", async () => {
	const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["SECRET result."]) });
	const ben = await benIn(session, "admin");
	await archived(chat, captain, true);
	await follow(session, "Go", ben);
	const waiting = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).firstHeld({ captain }, ctx));
	await eventually("the report waits", waiting);
	await roleIn(session, ben.person, "viewer");
	await archived(chat, captain, false);
	await eventually("nothing waits any more", async () => (await waiting()) === null);
	assert.doesNotMatch(await pi.transcript(chat), /SECRET/);
});

it("counts a followed session that is moved into the crew as crew alone, and tells each of its runs once", async () => {
	const session = await pi.makeSession(pi.root, "Joins", { model: await pi.model("Mine", ["Alpha.", "Beta."]) });
	await follow(session, "Go");
	await told("Alpha.");
	await moved(session, pi.root, captain);
	const now = await list();
	assert.deepEqual([now.crew.map(({ name }) => name), now.followed], [["Joins"], []]);
	await say(session, "Again");
	await told("Beta.");
	await pause(6_000);
	const text = await pi.transcript(chat);
	assert.equal(text.split("Beta.").length - 1, 1);
	assert.equal(text.split("Alpha.").length - 1, 1);
});

it("holds by another Admin's word once they give it", async () => {
	const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["One.", "Two."]) });
	const ben = await benIn(session, "admin");
	await follow(session, "Go", ben);
	await told("One.");
	await follow(session, "Go");
	await roleIn(session, ben.person, "viewer");
	assert.equal(
		(await read(session)).entries.filter(({ from }) => from === "person").length,
		1,
		"its first message once",
	);
	await say(session, "Again");
	await told("Two.");
});

for (const [what, done] of [
	["failed", false],
	["arrived with its answer lost", true],
] as const)
	it(`leaves nothing behind of a session whose first message ${what}, and one after another try`, async () => {
		const project = await placeIn("Webshop");
		const names = async () => (await pi.sessionsIn(project)).map(({ name }) => name);
		const busy = await pi.model("Busy", [callAnswer("bash", { command: "sleep 100" })]);
		const session = await pi.makeSession(project, "Fix login", { model: busy });
		const restore = await failing(pi, chat, SessionControl.name, "send", "the machine went away", done);
		await assert.rejects(follow(session, "Go"), /the machine went away/);
		restore();
		assert.deepEqual([(await list()).followed, await names()], [[], []]);
		const again = await pi.makeSession(project, "Fix login", { model: busy });
		await follow(again, "Go");
		assert.deepEqual([(await list()).followed.map((each) => each.session), await names()], [[again], ["Fix login"]]);
	});

const waitingNow = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).waiting({ captain }, ctx));

for (const [what, arrived] of [
	["never arrived", false],
	["arrived with its answer lost", true],
] as const) {
	it(`tells nothing more of a session whose report ${what} once its approver lost Admin, and goes on`, async () => {
		const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["SECRET. Merge?"]) });
		const ben = await benIn(session, "admin");
		await follow(session, "Go", ben);
		const restore = await failing(pi, session, SessionControl.name, "send", "the machine went away", arrived);
		await eventually("a first try", async () => (await waitingNow()).some(({ sending }) => sending));
		if (arrived) await told("SECRET");
		await pause(500);
		await roleIn(session, ben.person, "viewer");
		restore();
		await eventually("nothing waits any more", async () => (await waitingNow()).length === 0);
		const helper = await pi.makeSession(captain, "Helper", { model: await pi.model("Crew", ["Crew's own. Next?"]) });
		await say(helper, "Go");
		const text = await told("Crew's own.");
		assert.equal(text.split("SECRET").length - 1, arrived ? 1 : 0);
		if (!arrived) assert.ok(!text.includes(session) && !/Theirs|withheld/.test(text), "no trace of it");
	});

	it(`keeps the others of a group that ${what} when one is withdrawn, each told once`, async () => {
		const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["SECRET."]) });
		const helper = await pi.makeSession(captain, "Helper", { model: await pi.model("Crew", ["Crew's own."]) });
		const ben = await benIn(session, "admin");
		await archived(chat, captain, true);
		await follow(session, "Go", ben);
		await eventually("the first report", async () => (await waitingNow()).length === 1);
		await say(helper, "Go");
		await eventually("both reports", async () => (await waitingNow()).length === 2);
		const restore = await failing(pi, session, SessionControl.name, "send", "the machine went away", arrived);
		await archived(chat, captain, false);
		await eventually("a first try", async () => (await waitingNow()).filter(({ sending }) => sending).length === 2);
		if (arrived) await told("SECRET");
		await pause(500);
		await roleIn(session, ben.person, "viewer");
		restore();
		await eventually("nothing waits any more", async () => (await waitingNow()).length === 0);
		const text = await told("Crew's own.");
		assert.equal(text.split("Crew's own.").length - 1, 1);
		assert.equal(text.split("SECRET").length - 1, arrived ? 1 : 0);
		if (!arrived) assert.ok(!text.includes(session) && !/Theirs|withheld/.test(text), "no trace of it");
	});
}

it("starts from now by a new approval, leaving out a run that ended while none held", async () => {
	const session = await pi.makeSession(pi.root, "Theirs", {
		model: await pi.model("Mine", ["One.", "SECRET.", "Three."]),
	});
	const ben = await benIn(session, "admin");
	await follow(session, "Go", ben);
	await told("One.");
	const link = await pi.server().client(pi.owner, context);
	const answeredAt = () =>
		link.root(async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: session });
			const { summary } = await until(place.activity!, () => true, ctx);
			return (summary as SessionSummary).answeredAt;
		}, context);
	const before = await answeredAt();
	await roleIn(session, ben.person, "viewer");
	await say(session, "Alone");
	await eventually("the run nobody approved", async () => (await answeredAt()) > before);
	await follow(session, "Go");
	await pause(4_500);
	assert.doesNotMatch(await pi.transcript(chat), /SECRET/);
	await say(session, "Again");
	await told("Three.");
	const people = (await read(session)).entries.filter(({ from }) => from === "person").map(({ text }) => text);
	assert.deepEqual(people, ["Again", "Alone", "Go"], "its first message once");
});

it("follows a session no more once its approval lapsed or it was crew, however short", async () => {
	const [lapsed, visitor] = [
		await pi.makeSession(pi.root, "Lapsed", { model: await pi.model("One", ["One."]) }),
		await pi.makeSession(pi.root, "Visitor", { model: await pi.model("Two", ["Two."]) }),
	];
	const ben = await benIn(lapsed, "admin");
	await follow(lapsed, "Go", ben);
	await follow(visitor, "Go");
	await told("One.");
	await told("Two.");
	await roleIn(lapsed, ben.person, "viewer");
	await roleIn(lapsed, ben.person, "admin");
	await moved(visitor, pi.root, captain);
	await moved(visitor, captain, pi.root);
	await eventually("neither followed", async () => (await list()).followed.length === 0, 10);
	await assert.rejects(read(visitor), /no role there/);
});

it("still follows a session that was archived and restored", async () => {
	const session = await pi.makeSession(pi.root, "Back", { model: await pi.model("Mine", ["One.", "Two."]) });
	await follow(session, "Go");
	await told("One.");
	await archived(session, pi.root, true);
	await pause(2_500);
	assert.deepEqual((await list()).followed, []);
	await archived(session, pi.root, false);
	await pause(2_500);
	assert.deepEqual(
		(await list()).followed.map(({ name }) => name),
		["Back"],
	);
	await say(session, "Again");
	await told("Two.");
});

it("gives nothing of a transcript whose approval ended while it was being read", async () => {
	const session = await pi.makeSession(pi.root, "Theirs", { model: await pi.model("Mine", ["SECRET."]) });
	const ben = await benIn(session, "admin");
	await follow(session, "Go", ben);
	await told("SECRET.");
	let reads = 0;
	const restore = await around(pi, undefined, AgentConversation.name, "entries", async (call) => {
		const page = await call();
		reads++;
		await roleIn(session, ben.person, "viewer");
		return page;
	});
	await assert.rejects(read(session), /no role there/);
	restore();
	assert.equal(reads, 1, "it was read, and not given");
});
