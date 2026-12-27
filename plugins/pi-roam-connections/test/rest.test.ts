// A pack's own actions for a REST API: what they may say, the one request each becomes, and what comes back.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { CallId } from "../plugins/connections/activity.ts";
import { decideTool } from "../plugins/connections/rules.ts";
import { AddedCalls, Closed, listAdded, lookAtRest, ToolChanged } from "../plugins/connections/server/added.ts";
import { mayReach, publicFetch } from "../plugins/connections/server/net.ts";
import {
	byHost,
	EXTENSION,
	type PackFiles,
	packFor,
	readPack,
	servicesOf,
} from "../plugins/connections/server/packs.ts";
import { requestOf, restTools, restUrl } from "../plugins/connections/server/rest.ts";
import { FakeWeb } from "./fake-web.ts";

const KEY = { name: "X-Key", before: "" };
const ACTIONS = {
	check: { group: "read", method: "GET", path: "/taxes", title: "Taxes", description: "Lists taxes" },
	"list-books": {
		group: "read",
		method: "GET",
		path: "/books",
		title: "List books",
		description: "Lists books",
		inputs: {
			state: {
				in: "query",
				name: "filter[]",
				type: "string",
				description: "State",
				values: { open: "0" },
				as: "status is {value}",
			},
			title: { in: "query", name: "filter[]", type: "string", description: "Title", as: "title like {value}" },
			from: { in: "query", type: "string", description: "From", date: true },
			page: { in: "query", type: "integer", description: "Page", min: 1, max: 50 },
		},
		query: { order: "id" },
		answer: { items: "hydra:member", total: "hydra:totalItems", fields: ["id", "title"], link: "/show/{id}" },
	},
	"get-book": {
		group: "read",
		method: "GET",
		path: "/books/{id}",
		title: "Get a book",
		description: "Reads one",
		inputs: { id: { in: "path", type: "string", description: "Id", required: true } },
	},
	"post-note": {
		group: "send",
		method: "POST",
		path: "/notes",
		title: "Post a note",
		description: "Posts",
		inputs: {
			text: { in: "body", name: "note.text", type: "string", description: "Text", required: true, min: 1, max: 20 },
		},
		body: { note: { public: true } },
	},
	"drop-note": { group: "delete", method: "DELETE", path: "/notes", title: "Drop", description: "Drops" },
};
const files = (actions: object = ACTIONS, server: object = {}, more: PackFiles = {}): PackFiles => ({
	"plugin.json": JSON.stringify({
		$schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
		name: "books",
		version: "1.0.0",
		description: "Books",
		extensions: { [EXTENSION]: { title: "Books" } },
	}),
	"actions.json": JSON.stringify({ version: 1, server: { path: "/api", key: KEY, ...server }, actions }),
	...more,
});
const wrong = (actions: object, server?: object, more?: PackFiles) => {
	try {
		readPack(files(actions, server, more));
	} catch (error) {
		return (error as Error).message;
	}
	return "";
};
const one = (change: object) => ({ one: { ...ACTIONS["get-book"], ...change } });
const books = readPack(files());
const at = { service: "added-1", title: "Books", from: "", signIn: "key", header: KEY, pack: "books" } as const;
const added = { ...at, url: "https://books.example.com/api" };
const request = (tool: string, args: Record<string, unknown>) => requestOf(books.rest!, added, tool, args);

describe("a pack's actions", () => {
	it("are data within limits: only GET reads, and nothing steers the request", () => {
		assert.equal(wrong(ACTIONS), "");
		assert.match(wrong({}), /no actions/);
		assert.match(wrong(one({ method: "POST" })), /GET is for reading/);
		assert.match(wrong(one({ group: "write" })), /GET is for reading/);
		assert.match(wrong({ one: { ...ACTIONS["drop-note"], group: "write" } }), /DELETE deletes/);
		assert.match(wrong(ACTIONS, { onlyReads: true }), /only read/);
		for (const path of ["/../x/{id}", "//evil/{id}", "/a?b={id}", "/a{id}", "/%2e/{id}", "{id}", "/{id}/{id}"])
			assert.match(wrong(one({ path })), /path/, path);
		assert.match(wrong(one({ path: "/books" })), /path inputs/);
		assert.match(wrong(ACTIONS, { url: "https://a.example.com" }), /either/);
		assert.match(wrong(ACTIONS, { path: "/../x" }), /plain path/);
		assert.match(wrong(ACTIONS, { path: undefined, url: "http://a.example.com" }), /public https/);
		assert.match(wrong(ACTIONS, { path: undefined, url: "https://10.0.0.1" }), /public https/);
		assert.match(wrong(ACTIONS, { key: { name: "Host", before: "" } }), /no header/);
		for (const name of ["Authorization", "x-key", "Host", "Content-Length"])
			assert.match(wrong(ACTIONS, { headers: { [name]: "x" } }), /can't set/, name);
		assert.match(wrong(ACTIONS, { check: "get-book" }), /needs nothing/);
		assert.match(wrong(ACTIONS, { me: { path: "/../me", field: "id" } }), /server\.me\.path/);
		assert.match(wrong(one({ method: "POST", group: "write", body: { by: "{me}" } })), /needs server\.me/);
		assert.match(wrong(one({ surprise: true })), /surprise/);
		const mcp = JSON.stringify({ mcpServers: { a: { type: "streamable-http", url: "https://a.example.com/mcp" } } });
		const url = (host: string) => ({ path: undefined, url: `https://${host}/v2` });
		assert.equal(wrong(ACTIONS, url("a.example.com"), { "mcp.json": mcp }), "");
		assert.match(wrong(ACTIONS, url("b.example.com"), { "mcp.json": mcp }), /another one/);
	});

	it("are found by the pack's name, beside packs found by their host", () => {
		const packs = byHost([{ plugin: "a", value: [files()] }] as never, { report: () => {} }, "a");
		assert.deepEqual(servicesOf(packs), [
			{ pack: "books", mcp: false, title: "Books", url: "", onlyReads: false, notes: [] },
		]);
		assert.equal(packFor(packs, added)?.name, "books");
		assert.equal(packFor(packs, { url: added.url }), undefined, "its host alone says nothing");
	});

	it("become tools: reading asks, sending is off at first, deleting never happens", () => {
		const rule = (name: string, own?: "allow" | "ask") => {
			const tool = restTools(books.rest!).find((tool) => tool.name === name)!;
			return decideTool(own ? { s: { [name]: { rule: own, mark: tool.mark } } } : {}, "s", tool).rule;
		};
		assert.equal(rule("list-books"), "ask");
		assert.equal(rule("list-books", "allow"), "allow");
		assert.equal(rule("post-note"), "never");
		assert.equal(rule("post-note", "ask"), "ask");
		assert.equal(rule("post-note", "allow"), "ask", "each one is asked about");
		assert.equal(rule("drop-note", "allow"), "never");
	});
});

describe("a request", () => {
	it("is built from the inputs the pack names", () => {
		const { body, url } = request("list-books", { state: "open", title: "A & B is 1", page: 2 });
		assert.equal(url.origin + url.pathname, "https://books.example.com/api/books");
		assert.deepEqual(
			[...url.searchParams],
			[
				["order", "id"],
				["filter[]", "status is 0"],
				["filter[]", "title like A & B is 1"],
				["page", "2"],
			],
		);
		assert.equal(body, undefined);
		assert.deepEqual(request("post-note", { text: "$& {value}" }).body, {
			note: { public: true, text: "$& {value}" },
		});
		assert.deepEqual(request("post-note", { text: "again" }).body, { note: { public: true, text: "again" } });
	});

	it("refuses anything else before it goes out", () => {
		for (const id of ["..", ".", "", "a/b", "a?b", "a#b", "a%2Fb", "a\\b", "a b"])
			assert.throws(() => request("get-book", { id }), /is an id/, id);
		assert.throws(() => request("get-book", {}), /id is missing/);
		assert.throws(() => request("get-book", { id: 1 }), /is a text/);
		assert.throws(() => request("list-books", { filter: "x" }), /no input filter/);
		assert.throws(() => request("list-books", { state: "constructor" }), /is one of open/);
		assert.throws(() => request("list-books", { page: 0 }), /from 1 to 50/);
		assert.throws(() => request("list-books", { page: 1.5 }), /whole number/);
		assert.throws(() => request("list-books", { from: "2026-02-31" }), /a day/);
		assert.throws(() => request("post-note", { text: "x".repeat(21) }), /characters/);
		assert.throws(() => request("toString", {}), /no such action/);
		const fixed = readPack(files(ACTIONS, { path: undefined, url: "https://a.example.com" })).rest!;
		assert.throws(() => requestOf(fixed, added, "check", {}), /another host/);
	});
});

describe("the way there", () => {
	let web: FakeWeb;
	const calls = new AddedCalls();
	let line = 0;
	const send = (tool: string, args: Record<string, unknown>, more: { key?: string; mark?: string } = {}) => {
		const tools = restTools(books.rest!);
		const mark = more.mark ?? tools.find(({ name }) => name === tool)!.mark;
		return calls
			.send(
				`l${++line}` as CallId,
				added,
				{ key: more.key ?? web.key },
				{ tool, arguments: args },
				{ mark, listed: (all) => all, rest: books.rest },
			)
			.then((round) => (round as { result: Record<string, unknown> }).result);
	};
	const text = (result: Record<string, unknown>) => (result.content as { text: string }[])[0]!.text;

	beforeEach(async () => {
		web = new FakeWeb();
		await web.install();
		web.rest = { "/api": {}, "/api/taxes": { body: { ok: true } } };
	});
	afterEach(() => web.uninstall());

	it("reaches a private address only for the host a person confirmed, and never this computer", async () => {
		for (const address of ["10.1.2.3", "172.16.0.1", "192.168.1.20", "100.64.0.1", "fd12::1"]) {
			assert.equal(mayReach(address), false, address);
			assert.equal(mayReach(address, { near: true }), true, address);
		}
		for (const address of [
			"127.0.0.1",
			"0.0.0.0",
			"169.254.169.254",
			"::1",
			"fe80::1",
			"::ffff:127.0.0.1",
			"224.0.0.1",
			"100.100.100.200",
			"fd00:ec2::254",
		])
			assert.equal(mayReach(address, { near: true }), false, address);
		await assert.rejects(publicFetch("https://192.168.1.20/api"), { unfit: "notPublic" });
		await assert.rejects(publicFetch("https://127.0.0.1/", {}, { near: true }), { unfit: "notPublic" });
		const near = await lookAtRest("192.168.1.20", books);
		assert.deepEqual([near.unfit, near.added.near, near.added.url], ["", true, "https://192.168.1.20/api"]);
		const open = await lookAtRest("https://books.example.com/index.php?x=1", books);
		assert.deepEqual([open.unfit, open.added.near, open.added.url], ["", undefined, added.url]);
		for (const [given, kept] of [
			["https://a.example.com/shop/", "/shop/api"],
			["https://a.example.com/shop/api", "/shop/api"],
			["https://a.example.com/shop/index.php?p=1", "/shop/api"],
			["https://a.example.com/api/", "/api"],
		] as const)
			assert.equal(restUrl(books.rest!, given, false), `https://a.example.com${kept}`);
		assert.equal(
			web.hits.every(({ headers }) => headers["x-key"] === undefined),
			true,
			"looking shows no key",
		);
		assert.equal((await lookAtRest("http://books.example.com", books)).unfit, "notHttps");
	});

	it("says at once whether the key works", async () => {
		const checking = readPack(files(ACTIONS, { check: "check" })).rest;
		assert.equal((await listAdded(added, { key: web.key }, checking)).length, 5);
		await assert.rejects(listAdded(added, { key: "wrong" }, checking), Closed);
	});

	it("passes on what the pack keeps of an answer, with links to the service itself", async () => {
		const all = Array.from({ length: 130 }, (_, id) => ({ id, title: `Book ${id}`, secret: "x" }));
		web.rest["/api/books"] = { body: { "hydra:member": all, "hydra:totalItems": 4000 } };
		const { structuredContent } = (await send("list-books", {})) as { structuredContent: Record<string, unknown> };
		const items = structuredContent.items as unknown[];
		assert.deepEqual(items[1], { id: 1, title: "Book 1", url: "https://books.example.com/show/1" });
		assert.deepEqual([items.length, structuredContent.total, structuredContent.left_out], [100, 4000, 30]);
		web.rest["/api/books"] = { body: { other: [] } };
		assert.equal((await send("list-books", {})).isError, true);
		web.rest["/api/books/1"] = { body: { text: "x".repeat(300_000) } };
		assert.match(text(await send("get-book", { id: "1" })), /too long/);
		web.rest["/api/books/1"] = { body: "x".repeat(3_000_000) };
		assert.match(text(await send("get-book", { id: "1" })), /too long/);
		web.rest["/api/books/1"] = { body: "<h1>Hello</h1>" };
		assert.match(text(await send("get-book", { id: "1" })), /wasn't data/);
	});

	it("follows no redirect, repeats no key, and says when it is over", async () => {
		for (const location of ["https://open.example.com/x", "/api/taxes"]) {
			web.rest["/api/books/1"] = { status: 302, headers: { location } };
			await assert.rejects(send("get-book", { id: "1" }), { unfit: "notReached" });
		}
		assert.equal(web.to("open.example.com").length, 0);
		web.rest["/api/books/1"] = { status: 403, body: `not with ${web.key}` };
		assert.doesNotMatch(text(await send("get-book", { id: "1" })), new RegExp(web.key));
		await assert.rejects(send("get-book", { id: "1" }, { key: "old" }), Closed);
		await assert.rejects(send("get-book", { id: "1" }, { mark: "other" }), ToolChanged);
	});

	it("sends a note once, and says when nobody knows whether it went out", async () => {
		web.rest["/api/notes"] = { status: 201, body: { id: 7 } };
		assert.equal((await send("post-note", { text: "Hello" })).isError, undefined);
		const [hit] = web.to("books.example.com");
		assert.deepEqual([hit?.method, JSON.parse(hit?.body ?? "")], ["POST", { note: { public: true, text: "Hello" } }]);
		assert.match(text(await send("post-note", {})), /missing. Nothing was sent/);
		assert.equal(web.hits.length, 1);
		for (const answer of [
			{ status: 503 },
			{ cut: true as const },
			{ status: 307, headers: { location: "/api/notes" } },
		]) {
			web.rest["/api/notes"] = answer;
			const sent: number = web.hits.length;
			assert.match(text(await send("post-note", { text: "Hello" })), /isn't clear/);
			assert.equal(web.hits.length, sent + 1);
		}
		web.rest["/api/notes"] = { status: 422, body: "too short" };
		assert.match(text(await send("post-note", { text: "Hello" })), /422: too short/);
	});
});
