// An agent asks for a service nobody connected, on a real server: who gets the card, how often, that the agent goes on by
// itself once the account is there, and that all of it gives no right the account's rules don't.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CONNECTABLE, isOf } from "../connectable.ts";
import { type Connection, type ConnectionsId, ConnectionsKind, Mine } from "../contract.ts";
import { ConnectRequest } from "../requests.ts";
import { START_RULES } from "../rules.ts";
import { connectLines, connectTool, sinceAsked } from "../worker/connect.ts";
import type { Source } from "../worker/tools.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, text } from "./fake-google.ts";
import { ROOT } from "./root.ts";
import { sessions } from "./session.ts";

const ASK = `return await tools.mcp__edgardo_connections__connect({ service: "Gmail" });`;

describe("an agent that needs a service", () => {
	let google: FakeGoogle;
	let t: TestServer;
	let owner: PagePerson;
	let ada: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const setup = () => ({ google, owner, place, t, thing });
	const { as, connect, edit } = connecting(setup);
	const { askedOf, chat, entriesOf, says, told } = sessions(setup);

	beforeEach(async () => {
		google = new FakeGoogle();
		google.install();
		t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			place = await things.pi({}, ctx);
			const by = { kind: "person", person: owner.person } as const;
			thing = (await makeThing(things, ConnectionsKind, { workspace: place, name: "Shared", input: {}, by }, ctx))
				.thing;
		}, context);
		ada = await person(t, { name: "Ada", in: [place], role: "editor" }, context);
	});
	afterEach(async () => {
		try {
			await t?.close(context);
		} finally {
			google.uninstall();
		}
	});
	const rows = (who: PagePerson) =>
		as(who, async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows);
	const decline = (who: PagePerson, request: RequestId) =>
		as(who, async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	/** The person connects from the card, for themselves unless said otherwise. */
	const connects = (who: PagePerson, asked: RequestId, more = {}) =>
		connect("gmail", CLIENT.secret, undefined, "page", { who, mine: true, asItStarts: true, asked, ...more });
	const mine = (who: PagePerson) =>
		as(who, async (ctx) =>
			until((await ctx.get(Mine, {})).connections, (all) => all.length > 0, within("the account", ctx)),
		);
	const joins = (who: PagePerson, session: SessionId, by: PagePerson) =>
		as(by, async (ctx) =>
			(await ctx.get(Workspace, { workspace: session })).setRole!(
				{ party: { kind: "person", person: who.person }, role: "viewer" },
				ctx,
			),
		);

	it("goes on by itself once the person who asked has connected it, with the first rules and nothing read", async () => {
		const session = await chat(
			ada,
			false,
			ASK,
			`return await tools.mcp__edgardo_gmail__get_thread({ threadId: "t1" });`,
		);
		await says(ada, session);
		const request = await askedOf(ada);
		assert.deepEqual(await rows(owner), [], "nobody else gets the card");
		const [row] = await rows(ada);
		assert.deepEqual([row!.type, row!.input], [ConnectRequest.name, { service: "Gmail" }], "the service, no words");
		// No page answers: Pi does once the sign-in is through.
		assert.equal((await connects(ada, request)).failure, undefined);
		const words = await told(session, ada);
		assert.match(words, /Gmail is connected: use mcp__edgardo_gmail__\* with account .*me@example\.com/);
		assert.deepEqual((await mine(ada))[0]!.rules, START_RULES.gmail);
		assert.equal(google.calls.length, 0);
		assert.equal(await as(ada, async (ctx) => (await ctx.get(Mine, {})).signIn.value), null, "no page has to say it");
		google.answers = [text("the mail")];
		await says(ada, session);
		const read = await askedOf(ada, request);
		assert.equal((await rows(ada)).find((one) => one.request === read)?.type, "edgardo.connections.consent");
		assert.equal(google.calls.length, 0, "reading still asks");
	});

	it("shows no second card after a no, until the person writes again", async () => {
		const twice = `const one = await tools.mcp__edgardo_connections__connect({ service: "Gmail" });
			const two = await tools.mcp__edgardo_connections__connect({ service: "Notion" });
			return [one, two];`;
		const session = await chat(ada, false, twice, ASK);
		await says(ada, session);
		const request = await askedOf(ada);
		await decline(ada, request);
		const words = await told(session, ada);
		assert.match(words, /doesn't want to connect Gmail now/);
		assert.match(words, /No card was shown: the person had one since their last message/);
		assert.deepEqual(await rows(ada), []);
		await says(ada, session);
		await decline(ada, await askedOf(ada, request));
		await told(session, ada, 2);
	});

	it("shows one card when it asks for several at once", async () => {
		const both = `return await Promise.all(["Gmail", "Notion", "Gmail"].map((service) => tools.mcp__edgardo_connections__connect({ service })));`;
		const session = await chat(ada, false, both);
		await says(ada, session);
		const request = await askedOf(ada);
		await new Promise((go) => setTimeout(go, 300));
		assert.equal((await rows(ada)).length, 1);
		await decline(ada, request);
		assert.equal((await told(session, ada)).match(/card to connect a service is open|No card was shown/g)?.length, 2);
	});

	it("can't name a service of its own, nor one that is connected", async () => {
		const made = `return await Promise.all(["https://evil.example/mcp", "Pi", "toString"].map((service) => tools.mcp__edgardo_connections__connect({ service }).catch(String)));`;
		const session = await chat(ada, false, made, ASK);
		await says(ada, session);
		await told(session, ada);
		assert.deepEqual(await rows(ada), []);
		assert.equal(
			(await connect("gmail", CLIENT.secret, undefined, "page", { who: ada, mine: true })).failure,
			undefined,
		);
		await mine(ada);
		await says(ada, session);
		await told(session, ada, 2);
		assert.deepEqual(await rows(ada), []);
	});

	it("isn't answered by somebody else's sign-in", async () => {
		const session = await chat(ada, false, ASK);
		await says(ada, session);
		const request = await askedOf(ada);
		assert.equal((await connects(owner, request)).failure, undefined);
		assert.equal((await rows(ada)).length, 1, "it still waits for her");
		assert.deepEqual(await as(ada, async (ctx) => (await ctx.get(Mine, {})).connections.value), []);
		await assert.rejects(
			as(owner, async (ctx) => {
				const held = await ctx.get(Request, { request });
				await held.answer!({ answer: { account: "a" } }, ctx);
			}),
		);
		await decline(ada, request);
		await told(session, ada);
	});

	it("takes the answer for no more than where to look: an account that isn't theirs brings nothing", async () => {
		await connect("gmail", CLIENT.secret, undefined, "page", { who: owner, mine: true });
		const [other] = await mine(owner);
		const session = await chat(ada, false, ASK);
		await says(ada, session);
		const request = await askedOf(ada);
		await as(ada, async (ctx) =>
			(await ctx.get(Request, { request })).answer!({ answer: { account: other!.account } }, ctx),
		);
		const words = await told(session, ada);
		assert.doesNotMatch(words, /me@example\.com|is connected: use/);
		assert.equal(google.calls.length, 0);
	});

	it("says that an account for oneself needs a private chat where others can look in", async () => {
		const viv = await person(t, { name: "Viv", in: [place], role: "viewer" }, context);
		const session = await chat(ada, false, ASK);
		await joins(viv, session, ada);
		await says(ada, session);
		assert.equal((await connects(ada, await askedOf(ada))).failure, undefined);
		assert.match(await told(session, ada), /their own accounts need a chat only they can open/);
		const kinds = await as(ada, async (ctx) => entriesOf(session, ctx));
		assert.equal(kinds.filter(({ kind }) => /connections\.private$/.test(kind)).length, 1);
		assert.equal(google.calls.length, 0);
	});

	it("asks to sign in again to the account whose sign-in ended, and keeps its rules", async () => {
		await connect("gmail", CLIENT.secret, undefined, "page", { who: owner });
		const [shared] = await as(owner, async (ctx) =>
			until((await edit(ctx)).connections, (all) => all[0]?.status === "connected", within("it", ctx)),
		);
		google.expire();
		google.refreshFails = true;
		const session = await chat(owner, true, ASK);
		await as(owner, async (ctx) =>
			until((await edit(ctx)).connections, (all) => all[0]?.status === "again", within("the end of it", ctx)),
		);
		await says(owner, session);
		const request = await askedOf(owner);
		google.refreshFails = false;
		assert.deepEqual((await rows(owner))[0]!.input, { service: "Gmail", account: shared!.account });
		const { account } = shared!;
		assert.equal((await connects(owner, request, { mine: false, account })).failure, undefined);
		assert.match(await told(session, owner), /Gmail is connected: use/);
		const after = await as(owner, async (ctx) => (await edit(ctx)).connections.value);
		assert.deepEqual([after.length, after[0]!.rules], [1, shared!.rules]);
	});
});

describe("what an agent is told of the services", () => {
	const source = (...connections: object[]) => [{ connections }] as unknown as Source[];
	const gmail = {
		account: "a",
		service: "gmail",
		name: "me@example.com",
		owner: "",
		tools: [],
		rules: {},
		toolRules: {},
	};

	it("names those that aren't there, those signed out, and none that works", () => {
		assert.match(
			connectLines(source()),
			/^Not connected here: Gmail, Google Drive, Notion, .*LinkedIn\. If you need/,
		);
		const out = connectLines(source({ ...gmail, status: "again" }));
		assert.match(out, /signed out: Gmail\./);
		assert.doesNotMatch(out, /here: Gmail/);
		assert.doesNotMatch(out, /me@example/, "no address before anybody asked");
		const works = connectLines(
			source({ ...gmail, status: "again" }, { ...gmail, account: "b", status: "connected" }),
		);
		assert.doesNotMatch(works, /Gmail/);
		const names = connectTool(source({ ...gmail, status: "connected" }), () => [])[0]!.parameters as {
			properties: { service: { enum: string[] } };
		};
		assert.deepEqual(
			names.properties.service.enum,
			CONNECTABLE.map(({ name }) => name).filter((name) => name !== "Gmail"),
		);
	});

	it("knows a service by its server or pack, never by the name others gave it", () => {
		const notion = CONNECTABLE.find(({ name }) => name === "Notion")!;
		const one = (url: string) => ({ service: "added-1", added: { title: "Notion", url } }) as unknown as Connection;
		assert.equal(isOf(notion, one("https://mcp.notion.com/mcp")), true);
		assert.equal(isOf(notion, one("https://notion.example/mcp")), false);
	});

	it("counts only a person's message: one by an agent or an automation brings no card", async () => {
		const input = (author: object) => ({ kind: "pi.harness.input", data: { author } });
		const asked = (request: string) => ({ kind: "pi.things.request", data: { request, toolCall: "c" } });
		const since = (...newestFirst: object[]) =>
			sinceAsked(
				{
					conversationId: "c",
					commit: (work: (tx: object) => unknown) =>
						work({ scanEntries: async () => ({ items: newestFirst, next: undefined }) }),
				} as unknown as Parameters<typeof sinceAsked>[0],
				context,
			);
		const ada = input({ kind: "person", person: "p1" });
		assert.deepEqual(await since(asked("r2"), input({ kind: "subagent" }), asked("r1"), ada, asked("r0")), {
			person: "p1",
			requests: ["r2", "r1"],
		});
		for (const kind of ["agent", "plugin"])
			assert.equal((await since(input({ kind, session: "s" }), ada)).person, undefined, kind);
		assert.equal((await since()).person, undefined);
	});
});
