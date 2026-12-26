// Sessions a person asks a captain for, on a real server with real workers: the captain only offers them; one started in
// a person's project is followed by that person's word alone; one in the crew keeps to the captain's limit.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	RequestInbox,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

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
	const { SessionControl } = await import("@earendil-works/pi-roam/v1/sessions");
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
	const { SessionControl } = await import("@earendil-works/pi-roam/v1/sessions");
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
