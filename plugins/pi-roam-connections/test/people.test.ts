// Whose account an agent uses: two people, an Admin and the owner of Pi on a real server, with sessions' own workers and
// a scripted model, against a fake Google. Nothing here may ever read from somebody's account for somebody else.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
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
import type { AccountId, Line } from "../plugins/connections/activity.ts";
import { type ConnectionsId, ConnectionsKind, Mine } from "../plugins/connections/contract.ts";
import type { Rule, WorkingKind } from "../plugins/connections/rules.ts";
import { Accounts } from "../plugins/connections/server/account.ts";
import { Book, PERSONAL } from "../plugins/connections/server/book.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, question, text } from "./fake-google.ts";
import { READ, sessions } from "./session.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));

let google: FakeGoogle;
let t: TestServer;
let owner: PagePerson;
let ada: PagePerson;
let kim: PagePerson;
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
		thing = (await makeThing(things, ConnectionsKind, { workspace: place, name: "Google", input: {}, by }, ctx))
			.thing;
	}, context);
	ada = await person(t, { name: "Ada", in: [place], role: "editor" }, context);
	kim = await person(t, { name: "Kim", in: [place], role: "admin" }, context);
});
afterEach(async () => {
	try {
		await t?.close(context);
	} finally {
		google.uninstall();
	}
});

/** `who` signs in with `address`, for themselves alone unless `mine` is false. */
async function has(who: PagePerson, address: string, mine = true, service: "gmail" | "drive" = "gmail") {
	google.address = address;
	assert.equal((await connect(service, CLIENT.secret, undefined, "page", { who, mine })).failure, undefined);
	return mine ? own(who, address, service) : as(who, async (ctx) => one((await edit(ctx)).connections, address, ctx));
}
type List = Parameters<
	typeof until<readonly { account: AccountId; name: string; status: string; service: string }[]>
>[0];
const one = async (list: unknown, address: string, ctx: Parameters<typeof within>[1], service = "gmail") => {
	const found = (now: readonly { name: string; status: string; service: string }[]) =>
		now.some((row) => row.name === address && row.service === service && row.status === "connected");
	const all = await until(list as List, found, within(`${address} connected`, ctx));
	return all.find((row) => row.name === address && row.service === service)!.account;
};
const own = (who: PagePerson, address: string, service = "gmail") =>
	as(who, async (ctx) => one((await ctx.get(Mine, {})).connections, address, ctx, service));
const mine = (who: PagePerson) => as(who, async (ctx) => [...(await ctx.get(Mine, {})).connections.value]);
const rule = (who: PagePerson, account: AccountId, kind: WorkingKind, to: Rule) =>
	as(who, async (ctx) => (await ctx.get(Mine, {})).setRule({ account, kind, rule: to }, ctx));
const lines = (who: PagePerson, enough: (now: readonly Line[]) => boolean) =>
	as(who, async (ctx) => [...(await until((await ctx.get(Mine, {})).activity, enough, within("the log", ctx)))]);
const joins = (who: PagePerson, session: SessionId, by: PagePerson, role: "viewer" | "none" = "viewer") =>
	as(by, async (ctx) =>
		(await ctx.get(Workspace, { workspace: session })).setRole!(
			{ party: { kind: "person", person: who.person }, role },
			ctx,
		),
	);
const inbox = (who: PagePerson) =>
	as(who, async (ctx) => (await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx)).rows);
const yes = (who: PagePerson, request: RequestId) =>
	as(who, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
		const input = rows.find((row) => row.request === request)!.input as JsonValue;
		await (await ctx.get(Request, { request })).answer!({ answer: { yes: input } }, ctx);
		return input as Record<string, JsonValue>;
	});
/** Straight at the server, as a session's worker that lies about nothing but what is given. */
const tries = (session: SessionId, account: AccountId, authors?: string[], tool = "get_thread", more = {}) =>
	t.host.root(async (ctx) => {
		const by = { who: "agent", id: "", session } as const;
		const call = { service: "gmail", account, tool, arguments: {}, ...(authors ? { authors } : {}), ...more };
		const round = await (await ctx.get(Accounts, { place: PERSONAL })).call({ by, call }, ctx);
		return round.kind === "refused" ? round.why : round.kind;
	}, context);
const DRAFT = (account: string) =>
	`return await tools.mcp__google_gmail__create_draft({ account: ${JSON.stringify(account)}, to: "x" });`;
const FROM = (account: string) =>
	`return await tools.mcp__google_gmail__get_thread({ account: ${JSON.stringify(account)}, threadId: "t1" });`;

describe("a personal account", () => {
	it("works in its owner's own chat, for nobody else's agent, and nobody else sees it", async () => {
		google.answers = [text("the mail")];
		await has(ada, "ada@example.com");
		const session = await chat(ada, false, READ);
		await says(ada, session);
		assert.match(await told(session, ada), /the mail/);
		assert.deepEqual(google.used, ["ada@example.com"]);
		assert.equal((await lines(ada, (now) => now[0]?.outcome === "done")).length, 1);
		for (const other of [owner, kim]) {
			assert.deepEqual(await mine(other), []);
			assert.deepEqual(await lines(other, () => true), []);
			const theirs = await chat(other, false, READ);
			await says(other, theirs);
			assert.doesNotMatch(await told(theirs, other), /the mail|ada@/);
		}
		const place = await as(kim, async (ctx) => {
			const held = await edit(ctx);
			return JSON.stringify([held.connections.value, held.activity.value]);
		});
		assert.equal(place, "[[],[]]");
		assert.equal(google.calls.length, 1);
	});

	it("isn't there in a chat others can open, and the refusal names nobody", async () => {
		const account = await has(ada, "ada@example.com");
		const session = await chat(ada, true, READ);
		google.answers = [text("ok")];
		assert.equal(await tries(session, account, [ada.person]), "complete", "only Pi's owner and Admins could look");
		await person(t, { name: "Viv", in: [place], role: "viewer" }, context);
		await says(ada, session);
		assert.doesNotMatch(await told(session, ada), /ada@/);
		assert.equal(await tries(session, account, [ada.person]), "others");
		const [line] = await lines(ada, (now) => now.length > 1);
		assert.deepEqual([line!.by, line!.outcome], ["others", "refused"]);
		assert.equal(google.calls.length, 1);
	});

	it("shows the way to a private chat in one press, and is there once it is private", async () => {
		await has(ada, "ada@example.com");
		await person(t, { name: "Viv", in: [place], role: "viewer" }, context);
		const session = await chat(ada, true, "return await tools.mcp__pi_connections__private_chat({});");
		await says(ada, session);
		assert.match(await told(session, ada), /sees the button/);
		const kinds = await as(ada, async (ctx) => entriesOf(session, ctx));
		assert.equal(kinds.filter(({ kind }) => /private$/.test(kind)).length, 1);
		assert.doesNotMatch(JSON.stringify(kinds.filter(({ kind }) => /private$/.test(kind))), /ada/);
		// Alone in it, there is nothing to offer.
		const own = await chat(ada, false, "return tools.mcp__pi_connections__private_chat;");
		await says(ada, own);
		assert.match(await told(own, ada), /does not exist/);
	});

	it("is refused whenever it isn't sure who is there", async () => {
		const account = await has(ada, "ada@example.com");
		const session = await chat(ada, false);
		google.answers = [text("the mail")];
		assert.equal(await tries(session, account, [ada.person]), "complete");
		assert.equal(await tries(session, account), "others", "nobody said who wrote");
		assert.equal(await tries(session, account, [ada.person, kim.person]), "others", "an Admin wrote there");
		const kims = await chat(kim, false);
		assert.equal(await tries(session, account, [ada.person, `session:${kims}`]), "others", "her agent wrote there");
		assert.equal(await tries(kims, account, [kim.person]), "others");
		assert.equal(await tries(kims, account, [ada.person]), "others", "whatever the worker says");
		assert.equal(await tries("nowhere" as SessionId, account, [ada.person]).catch(() => "others"), "others");
		await joins(owner, session, ada);
		assert.equal(await tries(session, account, [ada.person]), "others", "Pi's owner was added");
		assert.equal(google.calls.length, 1);
	});

	it("stops when an Admin writes in the chat, also after a restart", async () => {
		google.answers = [text("the mail")];
		await has(ada, "ada@example.com");
		const session = await chat(ada, false, READ, READ, READ);
		await says(ada, session);
		assert.match(await told(session, ada), /the mail/);
		await says(kim, session);
		assert.match(await told(session, ada, 2), /personal account|not a function|not defined|undefined/);
		t = await t.restart(context);
		await says(ada, session);
		assert.doesNotMatch(await told(session, ada, 3), /the mail/);
		assert.equal(google.calls.length, 1);
	});

	it("asks its owner alone, and does nothing when someone joined meanwhile", async () => {
		const account = await has(ada, "ada@example.com");
		await rule(ada, account, "read", "ask");
		const session = await chat(ada, false, READ, READ);
		await says(ada, session);
		const request = await askedOf(ada);
		for (const other of [owner, kim]) {
			assert.deepEqual(await inbox(other), []);
			await assert.rejects(
				as(other, async (ctx) => {
					const held = await ctx.get(Request, { request });
					await held.answer!({ answer: { yes: {} } }, ctx);
				}),
			);
		}
		assert.equal((await lines(ada, ([now]) => now !== undefined))[0]!.outcome, "asked");
		t = await t.restart(context);
		await joins(kim, session, ada);
		const [over] = await lines(ada, ([now]) => now?.outcome === "refused");
		assert.equal(over!.by, "others", "it doesn't look as if it still waited");
		await yes(ada, request);
		assert.doesNotMatch(await told(session, ada), /the mail/);
		assert.equal(google.calls.length, 0);
		await joins(kim, session, ada, "none");
	});

	it("does nothing on the owner's yes when an Admin wrote in the chat meanwhile", async () => {
		const account = await has(ada, "ada@example.com");
		await rule(ada, account, "read", "ask");
		const session = await chat(ada, false, READ);
		await says(ada, session);
		const request = await askedOf(ada);
		await says(kim, session);
		await yes(ada, request);
		const [over] = await lines(ada, ([now]) => now?.outcome === "refused");
		assert.equal(over!.by, "others");
		assert.equal(google.calls.length, 0);
	});

	it("goes on after the owner's yes, and shows which account", async () => {
		const account = await has(ada, "ada@example.com");
		await rule(ada, account, "read", "ask");
		google.answers = [question(["ALLOW_ONCE", "DENY_ONCE"], "s1"), text("the mail")];
		const session = await chat(ada, false, READ);
		await says(ada, session);
		const first = await askedOf(ada);
		t = await t.restart(context);
		assert.equal((await yes(ada, first)).account, "ada@example.com");
		const second = await askedOf(ada, first);
		assert.deepEqual(await inbox(kim), [], "the service's own question too");
		await as(ada, async (ctx) =>
			(await ctx.get(Request, { request: second })).answer!({ answer: { choice: "ALLOW_ONCE" } }, ctx),
		);
		assert.match(await told(session, ada), /the mail/);
		assert.equal(google.calls.length, 2);
	});

	it("works in an ordinary chat of a Pi with one person, without making it private", async () => {
		for (const { person } of [ada, kim])
			await as(owner, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person }, ctx));
		await has(owner, "solo@example.com");
		for (const shared of [true, false]) {
			google.answers = [text("the mail")];
			const session = await chat(owner, shared, READ);
			await says(owner, session);
			assert.match(await told(session, owner), /the mail/, `shared: ${shared}`);
		}
	});

	it("sends mail only after its owner's own yes, and never once shared", async () => {
		const account = await has(ada, "ada@example.com");
		const again = { who: ada, mine: true, account };
		assert.equal((await connect("gmail", CLIENT.secret, undefined, "send", again)).failure, undefined);
		await rule(ada, account, "send", "ask");
		const args = { to: ["a@example.com"], subject: "Hi", body: "Words" };
		const named = JSON.stringify({ account: "ada@example.com", ...args });
		const SEND = `return await tools.mcp__google_gmail__send_message(${named});`;
		await own(ada, "ada@example.com");
		const session = await chat(ada, false, SEND);
		await says(ada, session);
		const request = await askedOf(ada);
		for (const other of [owner, kim]) assert.deepEqual(await inbox(other), []);
		assert.deepEqual(google.sent, []);
		await yes(ada, request);
		await told(session, ada);
		assert.equal(google.sent.length, 1);

		await as(ada, async (ctx) =>
			(await ctx.get(Mine, {})).share({ account, workspace: place, thing, everyone: true }, ctx),
		);
		const shared = await as(ada, async (ctx) => [
			...(await until(
				(
					await edit(ctx)
				).connections,
				(all) => all.some(({ status }) => status === "connected"),
				within("it shared", ctx),
			)),
		]);
		assert.equal(shared[0]!.rules.send, "never");
	});

	it("goes with its owner when they are removed from Pi", async () => {
		await has(ada, "ada@example.com");
		await has(owner, "owner@example.com");
		await as(owner, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ada.person }, ctx));
		const left = await t.host.root(async (ctx) => {
			const book = await ctx.get(Book, {});
			for (let tries = 0; ; tries++) {
				const { items } = await book.accounts.all.page({}, 10, ctx);
				if (items.length === 1 || tries > 100) return items.map(({ name }) => name);
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
		}, context);
		assert.deepEqual(left, ["owner@example.com"]);
	});
});

describe("several accounts", () => {
	it("reads from the default one, and says which; a draft needs the account named", async () => {
		const first = await has(ada, "ada@example.com");
		const second = await has(ada, "ada@work.example");
		assert.deepEqual(
			(await mine(ada)).map(({ account, standard }) => [account, standard]),
			[
				[first, true],
				[second, false],
			],
		);
		google.answers = [text("one"), text("two"), text("three")];
		const bare = `return await tools.mcp__google_gmail__create_draft({ to: "x" });`;
		const session = await chat(ada, false, READ, FROM("ada@work.example"), DRAFT("ada@work.example"), bare);
		await says(ada, session);
		assert.match(await told(session, ada), /default account, ada@example\.com/);
		await says(ada, session);
		await told(session, ada, 2);
		await says(ada, session);
		await told(session, ada, 3);
		assert.deepEqual(google.used, ["ada@example.com", "ada@work.example", "ada@work.example"]);
		assert.deepEqual(google.calls[2]!.arguments, { to: "x" }, "the service isn't told of Pi's own word");
		await says(ada, session);
		await told(session, ada, 4);
		assert.equal(google.calls.length, 3, "no draft without a name");
		assert.equal(await tries(session, first, [ada.person], "create_draft", { byDefault: true }), "account");
		await as(ada, async (ctx) => (await ctx.get(Mine, {})).setStandard({ account: second }, ctx));
		await as(ada, async (ctx) => (await ctx.get(Mine, {})).disconnect({ account: second }, ctx));
		assert.deepEqual(
			(await mine(ada)).map(({ name, standard }) => [name, standard]),
			[["ada@example.com", true]],
		);
	});

	it("keeps each account's rules and activity apart, and an address only once", async () => {
		const first = await has(ada, "ada@example.com");
		const second = await has(ada, "ada@work.example");
		await rule(ada, first, "read", "never");
		google.answers = [text("two")];
		const session = await chat(ada, false);
		assert.equal(await tries(session, first, [ada.person]), "rule");
		assert.equal(await tries(session, second, [ada.person]), "complete");
		const now = await lines(ada, (all) => all.length === 2 && all[0]!.outcome === "done");
		assert.deepEqual(
			now.map(({ account }) => account),
			[second, first],
		);
		assert.equal(await has(ada, "ada@example.com"), first, "signing in again keeps the account");
		assert.equal((await mine(ada)).length, 2);
		assert.equal((await mine(ada))[0]!.rules.read, "never", "and its rules");
		google.address = "someone@example.com";
		const other = await connect("gmail", CLIENT.secret, undefined, "page", { who: ada, mine: true, account: first });
		assert.equal(other.failure, "otherAccount");
		assert.equal((await mine(ada)).length, 2);
	});
});

describe("shared with a place", () => {
	it("works beside a person's own, each named", async () => {
		await has(owner, "office@example.com", false);
		await has(ada, "ada@example.com");
		google.answers = [text("one"), text("two")];
		const session = await chat(ada, false, READ, FROM("office@example.com"));
		await says(ada, session);
		await told(session, ada);
		await says(ada, session);
		await told(session, ada, 2);
		assert.deepEqual(google.used, ["ada@example.com", "office@example.com"]);
		await person(t, { name: "Viv", in: [place], role: "viewer" }, context);
		const open = await chat(ada, true, FROM("ada@example.com"), READ);
		await says(ada, open);
		assert.match(await told(open, ada), /account|enum|office@/);
		google.answers = [text("three")];
		await says(ada, open);
		assert.match(await told(open, ada, 2), /three/);
		assert.equal(google.used.at(-1), "office@example.com");
	});

	it("needs its owner's explicit word, a place they may edit, and ends when they take it back", async () => {
		const account = await has(ada, "ada@example.com");
		const share = (who: PagePerson, everyone: unknown) =>
			as(who, async (ctx) =>
				(await ctx.get(Mine, {})).share({ account, workspace: place, thing, everyone: everyone as true }, ctx),
			);
		await assert.rejects(share(ada, false));
		await assert.rejects(share(kim, true), /no such account/);
		await as(owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: place })).setRole!(
				{ party: { kind: "person", person: ada.person }, role: "viewer", thing },
				ctx,
			),
		);
		await assert.rejects(share(ada, true), /can't share/);
		await as(owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: place })).setRole!(
				{ party: { kind: "person", person: ada.person }, role: "editor", thing },
				ctx,
			),
		);
		await share(ada, true);
		assert.deepEqual(await mine(ada), []);
		google.answers = [text("the mail")];
		const session = await chat(kim, true, READ, READ);
		await as(kim, async (ctx) => one((await edit(ctx)).connections, "ada@example.com", ctx));
		await says(kim, session);
		assert.match(await told(session, kim), /the mail/);
		const back = (who: PagePerson) =>
			as(who, async (ctx) => withTicks(await edit(ctx), "edit")!.takeBack({ account }, ctx));
		await assert.rejects(back(kim), /only whoever signed in/);
		await back(ada);
		await says(kim, session);
		assert.doesNotMatch(await told(session, kim, 2), /the mail/);
		assert.equal(google.calls.length, 1);
		await own(ada, "ada@example.com");
	});
});
