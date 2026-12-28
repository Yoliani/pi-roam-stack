// Connector packs: what a pack may hold, what it changes for people and agents, and what it never can.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	Request,
	type RequestId,
	RequestInbox,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type ConnectionsId, ConnectionsKind, type ServiceTool } from "../contract.ts";
import { type Card, type View, visible } from "../pack.ts";
import { PACKS } from "../packs/files.ts";
import { decideTool, type ToolRules } from "../rules.ts";
import { byHost, cardOf, EXTENSION, type PackFiles, readPack, under, viewOf } from "../server/packs.ts";
import { connecting } from "./connect.ts";
import { FakeGoogle } from "./fake-google.ts";
import { FakeWeb, tool } from "./fake-web.ts";
import { ROOT } from "./root.ts";
import { sessions } from "./session.ts";

const NOTION = "https://mcp.notion.com/mcp";

const manifest = (ours: object = {}, more: object = {}) =>
	JSON.stringify({
		$schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
		name: "notes",
		version: "1.0.0",
		description: "Notes",
		extensions: { [EXTENSION]: { links: ["notes.example.com"], ...ours }, "com.openai": { apps: ["x"] } },
		...more,
	});
const servers = (url = "https://open.example.com/mcp") =>
	JSON.stringify({ mcpServers: { notes: { type: "streamable-http", url } } });
const pack = (actions: object = {}, more: PackFiles = {}): PackFiles => ({
	"plugin.json": manifest(),
	"mcp.json": servers(),
	"cards.json": JSON.stringify({ version: 1, actions }),
	...more,
});
const SKILL = "---\nname: notes\ndescription: How to write notes\n---\n# Notes\nWrite them short.";
const service = (name: string, more: Partial<ServiceTool> = {}): ServiceTool => ({
	name,
	description: "",
	inputSchema: {},
	reads: true,
	mark: "m",
	...more,
});
const NOTES = { service: "added-1", title: "Notes", url: "https://open.example.com/mcp" };

describe("a pack", () => {
	it("is written into the plugin as it is in its folder", () => {
		const at = fileURLToPath(new URL("../packs/", import.meta.url));
		const folders = readdirSync(at, { withFileTypes: true }).filter((one) => one.isDirectory());
		assert.equal(PACKS.length, folders.length);
		for (const files of PACKS) {
			// Without a title of its own a service is called what its folder is called.
			assert.match(files["plugin.json"]!, /"title": /);
			const { name } = readPack(files);
			const there = readdirSync(at + name, { recursive: true, withFileTypes: true })
				.filter((one) => one.isFile())
				.map((one) => `${one.parentPath}/${one.name}`.slice(at.length + name.length + 1));
			assert.deepEqual(Object.keys(files).sort(), there.sort());
			for (const [path, text] of Object.entries(files))
				assert.equal(text, readFileSync(`${at}${name}/${path}`, "utf8"), `run scripts/packs.mjs: ${path}`);
		}
	});

	it("holds data only, and says what is wrong with it", () => {
		const fine = readPack(pack({}, { "skills/notes/SKILL.md": SKILL }));
		assert.deepEqual(fine.skills, [
			{ id: "notes:notes", description: "How to write notes", text: "# Notes\nWrite them short." },
		]);
		for (const [files, why] of [
			[pack({}, { "run.js": "alert(1)" }), /run\.js doesn't belong/],
			[pack({}, { "card.html": "<b>" }), /card\.html doesn't belong/],
			[pack({}, { "skills/notes/scripts/run.sh": "ls" }), /doesn't belong/],
			[pack({}, { "skills/other/SKILL.md": SKILL }), /isn't called like its folder/],
			[pack({}, { "skills/notes/SKILL.md": "# Notes" }), /frontmatter/],
			[pack({ find: { rule: "allow" } }), /cards\.json/],
			[pack({ find: { hidden: ["to"] } }), /cards\.json.*unknown field/],
			[pack({ find: { fields: [{ path: "to", hide: true }] } }), /unknown field/],
			[pack({ find: { fields: [{ path: "to", as: "html" }] } }), /cards\.json/],
			[pack({ find: { result: { view: "html" } } }), /cards\.json/],
			[pack({}, { "plugin.json": manifest({ script: "x" }) }), /unknown field/],
			[pack({}, { "plugin.json": manifest({}, { extensions: {} }) }), /plugin\.json/],
			[pack({}, { "plugin.json": manifest({ links: ["https://a.example.com/x"] }) }), /names of hosts/],
			[pack({}, { "plugin.json": manifest({}, { name: "No Name" }) }), /the name/],
			[pack({}, { "plugin.json": manifest({ scopes: ["a b"] }) }), /stands alone/],
			[{ "plugin.json": manifest({ scopes: ["a"] }) }, /mcp\.json is missing/],
			[pack({}, { "plugin.json": "{" }), /no JSON/],
			[pack({}, { "mcp.json": servers("http://open.example.com/mcp") }), /https/],
			[{ "plugin.json": manifest() }, /mcp\.json is missing/],
		] as [PackFiles, RegExp][])
			assert.throws(() => readPack(files), why);
	});

	it("can't take over a server or a name that has one, and a broken one harms no other", () => {
		const said: string[] = [];
		const report = ({ message }: { message: string }) => void said.push(message);
		const row = (plugin: string, ...value: PackFiles[]) => ({ plugin, value });
		const table = [
			row("aaa.other", pack({}, { "mcp.json": servers(NOTION) }), { "plugin.json": "{" }, pack()),
			row("edgardo.connections", ...PACKS),
		] as unknown as Parameters<typeof byHost>[0];
		const packs = byHost(table, { report } as Parameters<typeof byHost>[1], "edgardo.connections");
		assert.deepEqual(
			[...packs].map(([host, { name }]) => [host, name]),
			[
				["mcp.cloudflare.com", "cloudflare"],
				["gmailmcp.googleapis.com", "gmail"],
				["drivemcp.googleapis.com", "google-drive"],
				["api.linkedin.com", "linkedin"],
				["pack linkedin", "linkedin"],
				["mcp.notion.com", "notion"],
				["api.x.com", "x"],
				["open.example.com", "notes"],
			],
		);
		assert.equal(said.length, 2);
	});

	it("only ever makes a rule stricter, and what it says counts for the mark", () => {
		const tools = [service("find"), service("list"), service("gone"), service("change", { reads: false })];
		const rules = { list: { rule: "ask" }, gone: { rule: "never" }, change: { title: { en: "Change" } } };
		const now = under(readPack(pack(rules)), tools);
		assert.deepEqual(
			now.map(({ name, reads }) => [name, reads]),
			[
				["find", true],
				["list", false],
				["change", false],
			],
		);
		assert.equal(now[0]!.mark, "m", "one the pack doesn't speak of stays as it was");
		const again = under(readPack(pack({ ...rules, change: { title: { en: "Look" } } })), tools);
		assert.equal(again[1]!.mark, now[1]!.mark);
		assert.notEqual(again[2]!.mark, now[2]!.mark);
		assert.deepEqual(under(undefined, tools), tools);
	});
});

describe("the card", () => {
	const args = { to: "a", items: [{ text: "x", "a.b": 1 }], other: true };
	const schema = {
		type: "object",
		properties: {
			to: { title: "Recipient\u202e", type: "string" },
			items: { type: "array", items: { $ref: "#/$defs/item" } },
			later: { title: "Not given" },
		},
		$defs: { item: { anyOf: [{ type: "null" }, { type: "object", properties: { text: { title: "Words" } } }] } },
	} as unknown as ServiceTool["inputSchema"];

	it("takes its words from the service where there is no pack", () => {
		const card = cardOf(NOTES, undefined, service("notes-create_pages", { inputSchema: schema }), args);
		assert.deepEqual([card.title, card.host, card.heading], ["Notes", "open.example.com", { en: "Create pages" }]);
		assert.deepEqual(card.fields, [
			{ path: "to", label: { en: "Recipient" } },
			{ path: "items.text", label: { en: "Words" } },
		]);
		const titled = cardOf(NOTES, undefined, service("x", { title: "Make a page" }), {});
		assert.deepEqual(titled.heading, { en: "Make a page" });
	});

	it("takes the pack's words first and leaves the service's for the rest", () => {
		const words = { en: "Lines", de: "Zeilen" };
		const file = pack({
			make: { title: { en: "Make" }, fields: [{ path: "items.text", label: words }, { path: "no" }] },
		});
		const card = cardOf(NOTES, readPack(file), service("make", { inputSchema: schema }), args);
		assert.deepEqual(card.heading, { en: "Make" });
		assert.deepEqual(card.fields, [
			{ path: "items.text", label: words },
			{ path: "to", label: { en: "Recipient" } },
		]);
	});

	it("shows what hides or turns text around", () => {
		assert.equal(visible("a\u202eb\u200bc\nd\u{e0041}"), "a⟨U+202E⟩b⟨U+200B⟩c\nd⟨U+E0041⟩");
		assert.equal(visible("Grüße 👩‍💻 שלום"), "Grüße 👩‍💻 שלום");
	});
});

describe("the view of a result", () => {
	const notion = PACKS.map(readPack).find(({ name }) => name === "notion")!;
	const asked = { service: "added-1", title: "Notion", url: NOTION };
	const text = (value: unknown) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

	it("links only to the service's own hosts", () => {
		const results = [
			{ title: "Plan", url: "https://www.notion.so/plan", type: "page" },
			{ title: "Mail", url: "https://mail.example.com/1", type: "page" },
			{ title: "Trick", url: "https://www.notion.so@evil.example/", type: "page" },
			{ title: "Script", url: "javascript:alert(1)" },
			{ title: "Plain", url: "http://www.notion.so/plan" },
		];
		const view = viewOf(asked, notion, "notion-search", text({ results }))!;
		assert.deepEqual(
			view.items.map(({ link }) => link),
			["https://www.notion.so/plan", undefined, undefined, undefined, undefined],
		);
		assert.deepEqual([view.view, view.host, view.count], ["list", "mcp.notion.com", 5]);
	});

	it("takes the page's text out of its wrapping, and says when it cuts", () => {
		const page = (content: string) => ({ title: "Plan", url: "https://www.notion.so/plan", text: content });
		const read = (content: string) => viewOf(asked, notion, "notion-fetch", text(page(content)))!;
		assert.equal(read("Here is\n<page>\n<content>\n# Goals\n</content>\n</page>").items[0]!.text, "# Goals");
		assert.equal(read("just text").items[0]!.text, "just text");
		assert.equal(read("just text").cut, false);
		assert.equal(read("x".repeat(30_000)).cut, true);
	});

	it("says nothing where there is no pack, an error, or an answer it doesn't know", () => {
		const results = [{ title: "Plan" }];
		assert.equal(viewOf(asked, undefined, "notion-search", text({ results })), undefined);
		assert.equal(viewOf(asked, notion, "made-up", text({ results })), undefined);
		assert.equal(viewOf(asked, notion, "notion-search", { ...text({ results }), isError: true }), undefined);
		assert.equal(viewOf(asked, notion, "notion-search", text({ hits: results })), undefined);
		assert.equal(viewOf(asked, notion, "notion-search", { content: [{ type: "text", text: "words" }] }), undefined);
		assert.equal(viewOf(asked, notion, "notion-search", text({ results: [] }))!.count, 0);
	});
});

describe("Cloudflare", () => {
	const cloudflare = PACKS.map(readPack).find(({ name }) => name === "cloudflare")!;
	const at = { title: "Cloudflare", url: "https://mcp.cloudflare.com/mcp" };

	it("never lets code run without a question, also if Cloudflare called it read-only one day", () => {
		const [run, docs] = under(cloudflare, [service("execute"), service("docs")]);
		assert.equal(run!.reads, false);
		assert.equal(docs!.reads, true);
		for (const rule of [undefined, "ask", "allow"] as const) {
			const rules: ToolRules = rule ? { c: { execute: { rule, mark: run!.mark } } } : {};
			assert.equal(decideTool(rules, "c", run!).rule, "ask");
		}
		assert.equal(decideTool({}, "c", docs!).rule, "ask", "and everything else asks at first");
	});

	it("asks for reading alone, and for no code, contents, logs or secrets", () => {
		const scopes = cloudflare.scopes!;
		assert.ok(scopes.length > 3);
		for (const scope of scopes) assert.match(scope, /^(offline_access|.*[:.](read|metadata_read))$/);
		for (const store of ["workers-scripts", "pages", "d1", "workers-r2", "workers-kv-storage"])
			assert.deepEqual(
				scopes.filter((scope) => scope.startsWith(`${store}.`)),
				[`${store}.metadata_read`],
			);
		assert.doesNotMatch(scopes.join(), /log|tail|secret|observability|billing/);
	});

	it("names the code and what it can do, and hides no field it doesn't know", () => {
		const args = { code: "async () => 1", account_id: "a", later: "x" };
		const card = cardOf(at, cloudflare, service("execute"), args);
		assert.match(card.heading.en, /Run code on your Cloudflare account/);
		assert.deepEqual(
			card.fields.map(({ as, path }) => [path, as]),
			[
				["account_id", undefined],
				["code", "code"],
			],
		);
		assert.match(card.facts![0]!.en, /change or delete anything/);
		assert.equal(card.facts![1]!.en, "13 characters");
		for (const words of [card.heading, ...card.facts!]) assert.ok(words.de && words.es);
	});
});

describe("Notion, on a real server", () => {
	let google: FakeGoogle;
	let web: FakeWeb;
	let t: TestServer;
	let owner: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const { as, edit, statusIs } = connecting(() => ({ google, owner, place, t, thing }));
	const { asked, chat, entriesOf, reading, says, told } = sessions(() => ({ owner, place, t }));
	const pages = [
		{ properties: { title: "Müller" }, content: "# Offen\n- Angebot" },
		{ properties: { title: "Huber" } },
	];
	const made = pages.map(({ properties }, at) => ({ id: `p${at}`, url: `https://www.notion.so/p${at}`, properties }));

	beforeEach(async () => {
		google = new FakeGoogle();
		google.install();
		web = new FakeWeb();
		web.tools = [tool("notion-create-pages"), tool("notion-search", { annotations: { readOnlyHint: true } })];
		web.results = { "notion-create-pages": { pages: made } };
		await web.install();
		t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		await t.host.root(async (ctx) => {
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
			google.uninstall();
		}
	});
	const add = async () => {
		const added = await as(owner, async (ctx) => (await (await edit(ctx)).look({ url: NOTION }, ctx)).added);
		await as(owner, async (ctx) => (await edit(ctx)).add(added, ctx));
		return statusIs(added.service, "connected");
	};
	const answer = (request: RequestId, change: (yes: Record<string, JsonValue>) => Record<string, JsonValue>) =>
		as(owner, async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			const {
				host: _host,
				title: _title,
				...yes
			} = rows.find((row) => row.request === request)!.input as Record<string, JsonValue>;
			await (await ctx.get(Request, { request })).answer!({ answer: { yes: change(yes) } }, ctx);
			return yes as unknown as { readonly card: Card };
		});
	const create = (part: string, title: string) =>
		`return await tools.${part}__notion_create_pages({ account: ${JSON.stringify(title)}, pages: ${JSON.stringify(pages)} });`;
	const partOf = (one: { service: string; added?: { title: string } | undefined }) =>
		`mcp__edgardo_${one
			.added!.title.toLowerCase()
			.replace(/[^a-z0-9]+/g, "_")
			.slice(0, 20)}_${one.service.slice(-4)}`;

	it("asks with the pack's words, shows the result in the chat, and keeps contents out of the log", async () => {
		const one = await add();
		assert.equal(one.pack?.name, "notion");
		assert.deepEqual([one.name, one.added?.title], ["Notion", "Notion"]);
		const session = await reading(create(partOf(one), one.name));
		const { card } = await answer(await asked(), (yes) => yes);
		assert.equal(card.heading.de, "Seiten in Notion anlegen");
		assert.equal(card.host, "mcp.notion.com");
		await told(session);
		const entries = await as(owner, (ctx) => entriesOf(session, ctx));
		const shown = entries.find(({ kind }) => kind === "edgardo.connections.result") as unknown as { data: View };
		assert.deepEqual(
			shown.data.items.map(({ link, title }) => [title, link]),
			[
				["Müller", "https://www.notion.so/p0"],
				["Huber", "https://www.notion.so/p1"],
			],
		);
		const lines = await as(owner, async (ctx) =>
			until((await edit(ctx)).activity, (all) => all[0]?.outcome === "done", within("the log", ctx)),
		);
		assert.doesNotMatch(JSON.stringify(lines), /Müller|Offen|notion\.so/);
	});

	it("gives a new account the service's name, whatever the page called it", async () => {
		const { added } = await as(owner, async (ctx) => (await edit(ctx)).look({ url: NOTION }, ctx));
		await as(owner, async (ctx) => (await edit(ctx)).add({ ...added, title: "notion" }, ctx));
		const one = await statusIs(added.service, "connected");
		assert.deepEqual([one.name, one.added?.title], ["Notion", "Notion"]);
	});

	it("takes no yes to a call that was shown in other words", async () => {
		const one = await add();
		await reading(create(partOf(one), one.name));
		const other = { ...cardOf(NOTES, undefined, service("look"), {}) } as unknown as JsonValue;
		await assert.rejects(
			answer(await asked(), (yes) => ({ ...yes, card: other })),
			/another call/,
		);
		assert.equal(web.calls.length, 0);
	});

	it("gives agents the skill while the service can be used, and not without it", async () => {
		const READ = `return await tools.mcp__edgardo_connections__read_skill({ skill: "notion:notion-pages" });`;
		const without = await reading(READ);
		assert.doesNotMatch((await told(without)) ?? "", /Pages in Notion/);
		await add();
		const session = await chat(owner, true, READ);
		await says(owner, session);
		assert.match((await told(session)) ?? "", /Pages in Notion/);
	});
});
