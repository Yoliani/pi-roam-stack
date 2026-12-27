// Google asks, a person answers, the call goes on: on a real server with a session's own worker and a scripted model,
// against a fake Google.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, Request, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type ConnectionsId, ConnectionsKind } from "../plugins/connections/contract.ts";
import { connecting } from "./connect.ts";
import { FakeGoogle, question, text } from "./fake-google.ts";
import { sessions } from "./session.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));
const ALL = ["ALLOW_ONCE", "ALLOW_OWNER_ALWAYS", "DENY_ONCE"];

let google: FakeGoogle;
let t: TestServer;
let owner: PagePerson;
let place: WorkspaceId;
let thing: ConnectionsId;
const { as, connect, statusIs } = connecting(() => ({ google, owner, place, t, thing }));

beforeEach(async () => {
	google = new FakeGoogle();
	google.install();
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		place = await things.pi({}, ctx);
		const by = { kind: "person", person: owner.person } as const;
		thing = (await makeThing(things, ConnectionsKind, { workspace: place, name: "Google", input: {}, by }, ctx))
			.thing;
	}, context);
	assert.equal((await connect("gmail")).failure, undefined);
	await statusIs("gmail", "connected");
});
afterEach(async () => {
	try {
		await t?.close(context);
	} finally {
		google.uninstall();
	}
});

const { asked, reading, told } = sessions(() => ({ owner, place, t }));
type Asked = Awaited<ReturnType<typeof asked>>;
const answer = (request: Asked, choice: string) =>
	as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { choice } }, ctx));
const accept = (choice: string) => ({
	approval_choice: { action: "accept", content: { approval_choice: choice } },
});

it("goes on with the person's answer, the same arguments and Google's state unchanged", async () => {
	google.stream = true;
	google.answers = [question(ALL, "state-1"), text("the mail")];
	const session = await reading();
	const request = await asked();
	assert.equal(google.calls.length, 1, "waits for the person");
	await answer(request, "ALLOW_OWNER_ALWAYS");
	assert.match(await told(session), /the mail/);
	assert.deepEqual(google.calls, [
		{ name: "get_thread", arguments: { threadId: "t1" } },
		{
			name: "get_thread",
			arguments: { threadId: "t1" },
			requestState: "state-1",
			inputResponses: accept("ALLOW_OWNER_ALWAYS"),
		},
	]);
});

it("asks again for every further question, and never reuses an answer", async () => {
	google.answers = [question(ALL, "state-1"), question(ALL, "state-2"), text("the mail")];
	const session = await reading();
	const first = await asked();
	await answer(first, "ALLOW_OWNER_ALWAYS");
	const second = await asked(first);
	assert.equal(google.calls.length, 2, "waits again");
	await answer(second, "DENY_ONCE");
	await told(session);
	assert.deepEqual(
		google.calls.map(({ inputResponses, requestState }) => [requestState, inputResponses]),
		[
			[undefined, undefined],
			["state-1", accept("ALLOW_OWNER_ALWAYS")],
			["state-2", accept("DENY_ONCE")],
		],
	);
});

it("tells Google and the agent when the person declines", async () => {
	const refusal = { ...text("Action canceled. The user declined the confirmation request."), isError: true };
	google.answers = [question(ALL, "state-1"), refusal];
	const session = await reading();
	const request = await asked();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	assert.match(await told(session), /declined/);
	assert.deepEqual(google.calls[1]!.inputResponses, { approval_choice: { action: "decline" } });
});

it("goes on after a restart of Pi while it waits", async () => {
	google.answers = [question(ALL, "state-1"), text("the mail")];
	const session = await reading();
	const request = await asked();
	t = await t.restart(context);
	await answer(request, "ALLOW_ONCE");
	assert.match(await told(session), /the mail/);
	assert.equal(google.calls[1]!.requestState, "state-1");
});

it("takes no answer Google didn't offer", async () => {
	google.answers = [question(["ALLOW_ONCE", "DENY_ONCE"], "state-1"), text("the mail")];
	const session = await reading();
	const request = await asked();
	await assert.rejects(answer(request, "ALLOW_TOOL_ALWAYS"));
	assert.equal(google.calls.length, 1);
	await answer(request, "DENY_ONCE");
	await told(session);
});

it("shows what was chosen to another person who could have answered", async () => {
	const other = await person(t, { name: "Ada", in: [place] }, context);
	google.answers = [question(ALL, "state-1"), text("the mail")];
	const session = await reading();
	const request = await asked();
	await answer(request, "ALLOW_OWNER_ALWAYS");
	await told(session);
	const { outcome, yourAnswer } = await as(other, async (ctx) =>
		withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx),
	);
	assert.equal(yourAnswer, undefined);
	assert.deepEqual(outcome?.kind === "resolved" && outcome.result, { choice: "ALLOW_OWNER_ALWAYS" });
});
