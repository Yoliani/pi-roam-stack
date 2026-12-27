// X and LinkedIn on a real server, both simulated: an app of one's own, and one post published after a yes to all of it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { AccountId } from "../plugins/connections/activity.ts";
import type { Added } from "../plugins/connections/added.ts";
import { RETURN_ADDRESS } from "../plugins/connections/client.ts";
import {
	type Connection,
	type ConnectionsId,
	ConnectionsKind,
	Mine,
	type SignInMethod,
} from "../plugins/connections/contract.ts";
import { countedByX, hasLink } from "../plugins/connections/count.ts";
import type { Card, View } from "../plugins/connections/pack.ts";
import { PACKS } from "../plugins/connections/packs/files.ts";
import { cardOf, readPack } from "../plugins/connections/server/packs.ts";
import { littleText, requestOf, restTools } from "../plugins/connections/server/rest.ts";
import type { ServiceId } from "../plugins/connections/services.ts";
import { follow } from "./connect.ts";
import { FakeWeb, tool } from "./fake-web.ts";
import { sessions } from "./session.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));
const x = PACKS.map(readPack).find(({ name }) => name === "x")!;
const linkedin = PACKS.map(readPack).find(({ name }) => name === "linkedin")!;
const POST = "publish-post";

describe("the X pack", () => {
	it("counts as X does", () => {
		const counts: [string, number][] = [
			["Hello", 5],
			["Grüße aus Graz", 14],
			["日本", 4],
			["Done 🎉", 7],
			["👨‍👩‍👧", 2],
			["🇦🇹", 2],
			["https://example.com/a/very/long/address/that/goes/on/and/on?with=more", 23],
			["See example.com.", 28],
			["See https://example.com, now", 32],
			["e\u0301", 1],
		];
		for (const [text, count] of counts) assert.equal(countedByX(text), count, text);
		for (const text of ["go to example.com", "http://a.at/x", "(www.example.co.uk)", "Example.COM"])
			assert.ok(hasLink(text), text);
		for (const text of ["no link", "me@example.com", "3.5 percent", "v1.2.3", "Well... yes"])
			assert.ok(!hasLink(text), text);
	});

	it("says how long a post is and what it costs, and sends none that is too long", () => {
		const [post] = restTools(x.rest!);
		const facts = (text: string) => cardOf({ title: "X", url: "https://api.x.com/mcp" }, x, post!, { text }).facts;
		assert.deepEqual(
			facts("Hello")?.map(({ en }) => en),
			["5 of 280 characters", "Costs $0.015 at X"],
		);
		assert.deepEqual(
			facts("Hello example.com")?.map(({ en }) => en),
			["29 of 280 characters", "Costs $0.20 at X, because of the link"],
		);
		const request = (text: string) => requestOf(x.rest!, { url: "https://api.x.com/mcp" }, POST, { text });
		assert.deepEqual(request("a".repeat(280)).body, { text: "a".repeat(280) });
		assert.throws(() => request("a".repeat(281)), /1 to 280 characters, and this one 281/);
		assert.throws(() => request("🎉".repeat(141)), /this one 282/);
		assert.equal(post!.group, "send");
	});
});

describe("the LinkedIn pack", () => {
	const added = { url: "https://api.linkedin.com" };
	it("writes a text so that LinkedIn shows what the person read", () => {
		assert.equal(
			littleText("Ab 9. Jänner: 3 + 4 = 7, 100 % & mehr!\nNeu"),
			"Ab 9. Jänner: 3 + 4 = 7, 100 % & mehr!\nNeu",
		);
		assert.equal(
			littleText("a_b *c* (d) [e] {f} <g> h|i ~j \\k"),
			"a\\_b \\*c\\* \\(d\\) \\[e\\] \\{f\\} \\<g\\> h\\|i \\~j \\\\k",
		);
		assert.equal(
			littleText("@[Anna](urn:li:person:1)"),
			"\\@\\[Anna\\]\\(urn:li:person:1\\)",
			"no mention by the back door",
		);
		assert.equal(
			littleText("Neu #Bau_2027, #Österreich #1"),
			"Neu {hashtag|\\#|Bau\\_2027}, {hashtag|\\#|Österreich} \\#1",
		);
		assert.equal(littleText("https://a.at/b#teil"), "https://a.at/b\\#teil");
	});

	it("puts the author in by itself, and only there", () => {
		const args = { text: "Von {me}", visibility: "connections" };
		const { body, url } = requestOf(linkedin.rest!, added, POST, args, "abc-1");
		assert.equal(url.href, "https://api.linkedin.com/rest/posts");
		assert.deepEqual(
			[body?.author, body?.commentary, body?.visibility],
			["urn:li:person:abc-1", "Von \\{me\\}", "CONNECTIONS"],
		);
		assert.throws(() => requestOf(linkedin.rest!, added, POST, { ...args, author: "x" }), /no input author/);
		assert.throws(() => requestOf(linkedin.rest!, added, POST, { text: "a" }), /visibility is missing/);
	});
});

describe("posting, on a real server", () => {
	let web: FakeWeb;
	let t: TestServer;
	let owner: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const pages: URL[] = [];
	const { askedOf, chat, entriesOf, says, told } = sessions(() => ({ owner, place, t }));
	const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await t.client(owner, context)).root(fn, context);
	/** The person's own account there, once `enough` holds. */
	const account = (enough: (one: Connection) => boolean) =>
		as(async (ctx) => {
			const all = await until(
				(await ctx.get(Mine, {})).connections,
				(all) => all.some(enough),
				within("the account", ctx),
			);
			return all.find(enough)!;
		});
	const signIn = (
		method: SignInMethod,
		which: { added: Added } | { account: AccountId; service: ServiceId },
		secret = "added" in which && which.added.pack === "linkedin" ? "made-up" : "",
	) =>
		as(async (ctx) => {
			const service = "added" in which ? which.added.service : which.service;
			const attempt = await (await ctx.get(Mine, {})).startSignIn({ method, ...which, service }, ctx);
			const sign = await ctx.get(CredentialSignIn, {});
			return follow(
				attempt,
				async ({ notices, prompt }) => {
					if (prompt!.type === "secret")
						return sign.answer({ prompt: prompt!.prompt, value: `{"id":"my-app","secret":"${secret}"}` }, ctx);
					const page = new URL(notices.find((notice) => notice.type === "auth_url")!.url);
					pages.push(page);
					const back = new URLSearchParams({ code: "c", state: page.searchParams.get("state")! });
					return fetch(`${page.searchParams.get("redirect_uri")}?${back}`);
				},
				ctx,
			);
		});
	const scopes = () => pages.at(-1)!.searchParams.get("scope");
	/** Connected as the page does it, with whatever address the person typed. */
	const connect = async () => {
		const { added, unfit } = await as(async (ctx) =>
			(await ctx.get(Mine, {})).look({ url: "https://api.x.com/mcp" }, ctx),
		);
		assert.deepEqual(
			[unfit, added.signIn, added.title, added.url],
			["", "app", "X", "https://api.x.com/mcp?read_only=true"],
			"the pack's own address, which only reads",
		);
		assert.equal(await signIn("client", { added }), undefined);
		return account(({ status }) => status === "connected");
	};
	const yes = (request: RequestId) =>
		as(async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			const input = rows.find((row) => row.request === request)!.input as Record<string, JsonValue>;
			const { host: _host, title: _title, ...yes } = input;
			await (await ctx.get(Request, { request })).answer!({ answer: { yes } }, ctx);
			return yes.card as unknown as Card;
		});

	beforeEach(async () => {
		pages.length = 0;
		web = new FakeWeb();
		web.app = "my-app";
		web.tools = [tool("search_posts", { annotations: { readOnlyHint: true } })];
		web.rest = { "/2/tweets": { status: 201, body: { data: { id: "42", text: "Hello" } } } };
		await web.install();
		t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		await t.host.root(async (ctx) => {
			// A Pi started for the first time makes its vault a moment later.
			const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
			await until(vault.thing, (id) => id !== "", within("the vault", ctx));
			const things = await ctx.get(Things, {});
			place = await things.pi({}, ctx);
			const by = { kind: "person", person: owner.person } as const;
			thing = (
				await makeThing(things, ConnectionsKind, { workspace: place, name: "Connections", input: {}, by }, ctx)
			).thing;
		}, context);
	});
	afterEach(async () => {
		try {
			await t?.close(context);
		} finally {
			web.uninstall();
		}
	});

	it("reads first; posting is a permission of its own, then each post waits for a yes to all of it", async () => {
		const one = await connect();
		assert.equal(scopes(), "tweet.read users.read offline.access");
		assert.equal(pages[0]!.searchParams.get("redirect_uri"), RETURN_ADDRESS);
		assert.equal(pages[0]!.searchParams.get("client_id"), "my-app");
		assert.deepEqual([one.sends, one.tools.map(({ name }) => name)], [false, [POST, "search_posts"]]);
		const part = `mcp__x_${one.service.slice(-4)}`;
		const code = (text: string) =>
			`return await tools.${part}__publish_post(${JSON.stringify({ account: "X", text })});`;

		assert.equal(await signIn("send", { account: one.account, service: one.service }), undefined);
		assert.equal(scopes(), "tweet.read users.read offline.access tweet.write");
		const on = await account(({ sends, status }) => sends === true && status === "connected");
		assert.equal(on.toolRules[POST]?.rule, "ask");
		await assert.rejects(
			as(async (ctx) =>
				(await ctx.get(Mine, {})).setToolRule({ account: one.account, tools: [POST], rule: "allow" }, ctx),
			),
			/just reads/,
		);

		const session = await chat(owner, false, code("Hello"));
		await says(owner, session);
		const request = await askedOf(owner);
		const posted = () => web.hits.filter(({ path }) => path === "/2/tweets");
		assert.equal(posted().length, 0, "nothing goes out before the yes");
		const card = await yes(request);
		assert.deepEqual(
			card.facts?.map(({ de }) => de),
			["5 von 280 Zeichen", "Kostet bei X 0,015 $"],
		);
		assert.match(await told(session, owner), /42/);
		assert.deepEqual(
			posted().map(({ body, method }) => [method, body]),
			[["POST", '{"text":"Hello"}']],
		);
		const entries = await as((ctx) => entriesOf(session, ctx));
		const { data } = entries.find(({ kind }) => kind === "wizards.connections.result") as unknown as { data: View };
		assert.equal(data.items[0]!.link, "https://x.com/i/web/status/42");

		assert.equal(await signIn("page", { account: one.account, service: one.service }), undefined);
		assert.match(scopes()!, /tweet\.write/, "signing in again keeps the permission");
	});

	it("publishes on the person's own LinkedIn profile, and asks them to sign in again when that has run out", async () => {
		web.rest = {
			"/v2/userinfo": { body: { sub: "abc-1", name: "Anna" } },
			"/rest/posts": { status: 201, headers: { "x-restli-id": "urn:li:share:77" } },
		};
		const { added, unfit } = await as(async (ctx) =>
			(await ctx.get(Mine, {})).look({ url: "https://api.linkedin.com", pack: "linkedin" }, ctx),
		);
		assert.deepEqual([unfit, added.signIn, added.title], ["", "app", "LinkedIn"]);
		assert.equal(await signIn("client", { added }), undefined);
		const one = await account(({ status }) => status === "connected");
		assert.equal(`${pages[0]!.origin}${pages[0]!.pathname}`, "https://www.linkedin.com/oauth/v2/authorization");
		assert.equal(scopes(), "openid profile w_member_social");
		assert.equal(pages[0]!.searchParams.get("code_challenge"), null);
		assert.deepEqual([one.sends, one.tools.map(({ name }) => name)], [undefined, [POST]]);

		const code = `return await tools.mcp__linkedin_${one.service.slice(-4)}__publish_post({ account: "LinkedIn", text: "Neu: #Shop (Graz)", visibility: "everyone" });`;
		const before = await chat(owner, false, code);
		await says(owner, before);
		await told(before, owner);
		assert.equal(
			web.hits.filter(({ path }) => path === "/rest/posts").length,
			0,
			"off until the person switches it on",
		);
		await as(async (ctx) =>
			(await ctx.get(Mine, {})).setToolRule({ account: one.account, tools: [POST], rule: "ask" }, ctx),
		);
		const session = await chat(owner, false, code);
		await says(owner, session);
		await yes(await askedOf(owner));
		assert.match(await told(session, owner), /urn:li:share:77/);
		const posts = web.hits.filter(({ path }) => path === "/rest/posts");
		assert.deepEqual(
			posts.map(({ body, headers }) => {
				const { author, commentary, visibility } = JSON.parse(body);
				return [headers["linkedin-version"], author, commentary, visibility];
			}),
			[["202611", "urn:li:person:abc-1", "Neu: {hashtag|\\#|Shop} \\(Graz\\)", "PUBLIC"]],
		);
		const entries = await as((ctx) => entriesOf(session, ctx));
		const { data } = entries.find(({ kind }) => kind === "wizards.connections.result") as unknown as { data: View };
		assert.equal(data.items[0]!.link, "https://www.linkedin.com/feed/update/urn:li:share:77/");

		const late = await chat(owner, false, code);
		await says(owner, late);
		const last = await askedOf(owner);
		// Only now: an agent isn't offered the tool once Pi knows that the sign-in has run out.
		web.access.clear();
		await yes(last);
		assert.match(await told(late, owner), /sign in again/);
		await account(({ status }) => status !== "connected");
		assert.equal(web.hits.filter(({ path }) => path === "/rest/posts").length, 1);
	});

	it("still offers posting after the agent read something on X", async () => {
		const { account: id, service } = await connect();
		assert.equal(await signIn("send", { account: id, service }), undefined);
		await account(({ sends, status }) => sends === true && status === "connected");
		await as(async (ctx) =>
			(await ctx.get(Mine, {})).setToolRule({ account: id, tools: ["search_posts"], rule: "allow" }, ctx),
		);
		const part = `mcp__x_${service.slice(-4)}`;
		const session = await chat(
			owner,
			false,
			`return await tools.${part}__search_posts({ account: "X" });`,
			`return await tools.${part}__publish_post({ account: "X", text: "Hello" });`,
		);
		await says(owner, session);
		await told(session, owner);
		const { tools } = await account((one) => one.account === id);
		assert.deepEqual(
			tools.map(({ name }) => name),
			[POST, "search_posts"],
		);
		await says(owner, session);
		await yes(await askedOf(owner));
		assert.match(await told(session, owner, 2), /42/);
	});

	it("never repeats a post nobody knows about, and posts from no shared account", async () => {
		const { account: id, service } = await connect();
		assert.equal(await signIn("send", { account: id, service }), undefined);
		await account(({ sends, status }) => sends === true && status === "connected");
		web.rest = { "/2/tweets": { cut: true } };
		const part = `mcp__x_${service.slice(-4)}`;
		const session = await chat(
			owner,
			false,
			`return await tools.${part}__publish_post({ account: "X", text: "Hi" });`,
		);
		await says(owner, session);
		await yes(await askedOf(owner));
		assert.match(await told(session, owner), /isn't clear whether X did this/);
		assert.equal(web.hits.filter(({ path }) => path === "/2/tweets").length, 1);

		await as(async (ctx) =>
			(await ctx.get(Mine, {})).share({ account: id, workspace: place, thing, everyone: true }, ctx),
		);
		const shared = await as(async (ctx) => {
			const held = withTicks(await ctx.get(ConnectionsKind.contract, { workspace: place, thing }), "edit")!;
			return (
				await until(
					held.connections,
					(all) => all.some(({ status }) => status === "connected"),
					within("it shared", ctx),
				)
			).map(({ tools }) => tools.map(({ name }) => name));
		});
		assert.deepEqual(shared, [["search_posts"]]);
	});
});
