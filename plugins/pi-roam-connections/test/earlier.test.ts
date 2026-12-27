// What a version without accounts left behind: whose it becomes, and that it stays off where that isn't sure.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { AccountId, CallId, Line } from "../plugins/connections/activity.ts";
import { type ConnectionsId, ConnectionsKind, Mine, PersonalKind } from "../plugins/connections/contract.ts";
import { START_RULES } from "../plugins/connections/rules.ts";
import { Earlier, RuleBook, SignIns } from "../plugins/connections/server/earlier.ts";
import { Log } from "../plugins/connections/server/log.ts";
import { connecting } from "./connect.ts";
import { CLIENT, FakeGoogle, text } from "./fake-google.ts";
import { READ, sessions } from "./session.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));

let google: FakeGoogle;
let t: TestServer;
let owner: PagePerson;
let place: WorkspaceId;
let thing: ConnectionsId;
const setup = () => ({ google, owner, place, t, thing });
const { as, connect, edit } = connecting(setup);
const { chat, says, told } = sessions(setup);

beforeEach(async () => {
	google = new FakeGoogle();
	google.install();
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	place = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});
afterEach(async () => {
	try {
		await t?.close(context);
	} finally {
		google.uninstall();
	}
});

const later = (address: string) =>
	as(owner, async (ctx) => {
		const all = await until(
			(await ctx.get(Mine, {})).connections,
			(now) => now.some((one) => one.name === address && one.status === "connected"),
			within("the account", ctx),
		);
		return all[0]!;
	});

/** A thing as version d6d7360 left it: Gmail signed in as `address`, the client beside it, a rule and a line of its log. */
async function leave(address: string) {
	await as(owner, async (ctx) => {
		await until((await ctx.get(Mine, {})).thing, (id) => id !== "", within("the seeded thing", ctx));
	});
	const access = google.signedIn(address);
	await t.host.root(async (ctx) => {
		const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(vault.thing, (id) => id !== "", within("the vault", ctx));
		const by = { kind: "person", person: owner.person } as const;
		const input = { workspace: place, name: "Google", input: {}, by };
		thing = (await makeThing(await ctx.get(Things, {}), ConnectionsKind, input, ctx)).thing;
		const secrets = await ctx.get(Secrets, {});
		const put = (value: unknown) =>
			secrets.put({ thing, value: new TextEncoder().encode(JSON.stringify(value)) }, ctx);
		const client = { id: CLIENT.id, secret: CLIENT.secret };
		const gmail = {
			service: "gmail",
			client,
			access,
			refresh: `refresh-${address}`,
			expires: Date.now() + 3_600_000,
		};
		const tokens = { gmail: await put(gmail), "client.google": await put(client) };
		await SignIns.start(thing, tokens, ctx);
		await RuleBook.start(thing, { ...START_RULES, gmail: { ...START_RULES.gmail!, draft: "ask" } }, ctx);
		const line = {
			line: "old" as CallId,
			at: Date.now() as Line["at"],
			who: "agent" as const,
			id: "",
			session: "",
			service: "gmail",
			account: "" as AccountId | "",
			owner: "" as const,
			tool: "get_thread",
			kind: "read",
			rule: "allow" as const,
			by: "connection" as const,
			outcome: "done" as const,
			connections: thing,
			call: "",
			approved: false,
		};
		await (await ctx.get(Log, {})).begin(line, ctx);
	}, context);
	return thing;
}

it("becomes personal without a new sign-in when Pi has one person", async () => {
	await leave("me@example.com");
	t = await t.restart(context);
	const account = await later("me@example.com");
	assert.deepEqual([account.owner, account.standard, account.rules.draft], [owner.person, true, "ask"]);
	assert.equal(google.authorized.length, 0);
	await as(owner, async (ctx) => {
		const held = await ctx.get(Mine, {});
		// Taken in after the accounts.
		await until(held.clients, (all) => all.length === 1 && all[0] === "google", within("the client", ctx));
		await until(held.activity, (all) => all.length === 1 && all[0]!.account === account.account, within("log", ctx));
		const shared = await edit(ctx);
		assert.deepEqual([shared.connections.value, shared.activity.value], [[], []]);
	});
	google.answers = [text("the mail")];
	const session = await chat(owner, false, READ);
	await says(owner, session);
	assert.match(await told(session), /the mail/);
	t = await t.restart(context);
	await later("me@example.com");
	assert.equal(await as(owner, async (ctx) => (await ctx.get(Mine, {})).connections.value.length), 1);
});

it("stays off with others in Pi, until somebody signs in with the same address", async () => {
	const ada = await person(t, { name: "Ada", in: [place], role: "editor" }, context);
	const setRole = (role: "editor" | "none") =>
		as(owner, async (ctx) =>
			(await ctx.get(Workspace, { workspace: place })).setRole!(
				{ party: { kind: "person", person: ada.person }, role },
				ctx,
			),
		);
	await leave("me@example.com");
	// Someone who lost their role is still somebody who may have signed in.
	await setRole("none");
	t = await t.restart(context);
	const [old] = await as(owner, async (ctx) =>
		until((await edit(ctx)).connections, (all) => all.length === 1, within("it", ctx)),
	);
	assert.deepEqual([old!.status, old!.name, old!.by, old!.owner], ["unclaimed", "", "", ""]);
	const session = await chat(owner, false, READ);
	await says(owner, session);
	await told(session);
	assert.equal(google.calls.length, 0);
	await setRole("editor");
	google.address = "ada@example.com";
	const adas = { who: ada, mine: true };
	assert.equal((await connect("gmail", CLIENT.secret, undefined, "page", adas)).failure, undefined);
	assert.equal(await as(owner, async (ctx) => (await edit(ctx)).connections.value.length), 1, "not hers");
	google.address = "me@example.com";
	assert.equal((await connect("gmail", CLIENT.secret, undefined, "page", { mine: true })).failure, undefined);
	const account = await later("me@example.com");
	assert.equal(account.rules.draft, "ask", "with the rules it had");
	await as(owner, async (ctx) => {
		await until((await edit(ctx)).connections, (all) => all.length === 0, within("it gone", ctx));
		await until((await ctx.get(Mine, {})).activity, (all) => all.length === 1, within("its log", ctx));
	});
});

it("takes an interrupted pass up again without doubling anything", async () => {
	await leave("me@example.com");
	const again = () =>
		t.host.root(async (ctx) => {
			const held = await ctx.get(Earlier, { thing });
			await Promise.all([held.takeIn({}, ctx), held.takeIn({}, ctx)]);
		}, context);
	await again();
	await again();
	await later("me@example.com");
	assert.equal(await as(owner, async (ctx) => (await ctx.get(Mine, {})).connections.value.length), 1);
});

it("calls the page with everything Connections, also where an earlier version named it, and keeps a person's name", async () => {
	const named = (rename?: string) =>
		t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const one = await ctx.get(OneThing, { kind: PersonalKind.name });
			const thing = await until(one.thing, (id) => id !== "", within("the thing", ctx));
			if (rename) await things.rename({ thing, name: rename }, ctx);
			return things.nameOf({ thing }, ctx);
		}, context);
	assert.equal(await named(), "Connections");
	await named("Personal connections");
	t = await t.restart(context);
	for (let tries = 0; tries < 100 && (await named()) !== "Connections"; tries++)
		await new Promise((go) => setTimeout(go, 20));
	assert.equal(await named(), "Connections");
	await named("My accounts");
	t = await t.restart(context);
	await new Promise((go) => setTimeout(go, 300));
	assert.equal(await named(), "My accounts");
});
