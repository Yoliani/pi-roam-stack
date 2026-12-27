// gSales on a real server, with a simulated gSales: connected with an address and a key, read, and never changed.
import assert from "node:assert/strict";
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
import type { Added } from "../plugins/connections/added.ts";
import { type ConnectionsId, ConnectionsKind, Mine } from "../plugins/connections/contract.ts";
import type { Card, View } from "../plugins/connections/pack.ts";
import { PACKS } from "../plugins/connections/packs/files.ts";
import { readPack } from "../plugins/connections/server/packs.ts";
import { requestOf } from "../plugins/connections/server/rest.ts";
import { connecting, follow } from "./connect.ts";
import { FakeGoogle } from "./fake-google.ts";
import { FakeWeb } from "./fake-web.ts";
import { sessions } from "./session.ts";

const ROOT = fileURLToPath(new URL("../plugins/connections/", import.meta.url));
const gsales = PACKS.map(readPack).find(({ name }) => name === "gsales")!;
const URL_ = "https://gsales.example.com/gsales3/api";
const offer = (id: number, more: object = {}) => ({
	id,
	invoiceno: `ang-${id}`,
	status_id: 0,
	created: "2026-11-16 10:00:00",
	validuntil: "2026-12-16",
	netamount: 1234.5,
	amount: 1481.4,
	customers_id: 7,
	customerno: "s7",
	customer_company: "Müller Bau",
	customer_lastname: "Müller",
	bank_iban: "secret",
	...more,
});

describe("the gSales pack", () => {
	it("only reads, and words each of its actions", () => {
		const { actions, server } = gsales.rest!;
		assert.equal(server.onlyReads, true);
		for (const [name, { answer, group, inputs = {}, method }] of Object.entries(actions)) {
			assert.deepEqual([group, method], ["read", "GET"], name);
			const card = gsales.actions[name]!;
			assert.ok(card.title?.de && card.title.en.includes("gSales"), name);
			assert.deepEqual(card.fields?.map(({ path }) => path).sort(), Object.keys(inputs).sort(), name);
			for (const { label } of card.fields ?? []) assert.ok(label?.de, name);
			const paths = [card.result!.title!, ...card.result!.fields!.map(({ path }) => path)];
			for (const path of paths) assert.ok(answer?.fields?.includes(path), `${name}: ${path} isn't passed on`);
			assert.doesNotMatch(String(answer?.fields), /bank|sepa|birthdate/);
		}
	});

	it("asks for last month's open offers as gSales wants it", () => {
		const { url } = requestOf(gsales.rest!, { url: URL_ }, "list-offers", {
			state: "open",
			created_from: "2026-11-01",
			created_before: "2026-12-01",
			sort: "amount",
			direction: "down",
		});
		assert.equal(url.pathname, "/gsales3/api/offers");
		assert.deepEqual(url.searchParams.getAll("filter[]"), [
			"status_id is 0",
			"created biggerOrEqual 2026-11-01",
			"created smaller 2026-12-01",
		]);
		assert.deepEqual([url.searchParams.get("order"), url.searchParams.get("orderDir")], ["amount", "desc"]);
	});
});

describe("gSales, on a real server", () => {
	let google: FakeGoogle;
	let web: FakeWeb;
	let t: TestServer;
	let owner: PagePerson;
	let place: WorkspaceId;
	let thing: ConnectionsId;
	const { as, edit, statusIs } = connecting(() => ({ google, owner, place, t, thing }));
	const { asked, entriesOf, reading, told } = sessions(() => ({ owner, place, t }));

	beforeEach(async () => {
		google = new FakeGoogle();
		google.install();
		web = new FakeWeb();
		web.rest = {
			"/gsales3/api/articles": { body: { "hydra:member": [], "hydra:totalItems": 0 } },
			"/gsales3/api/offers": {
				body: {
					"hydra:member": [offer(1), offer(2, { customer_company: "", status_id: 9 })],
					"hydra:totalItems": 2,
				},
			},
		};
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
			const made = { workspace: place, name: "Connections", input: {}, by };
			thing = (await makeThing(things, ConnectionsKind, made, ctx)).thing;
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
	const look = () =>
		as(owner, async (ctx) =>
			(await edit(ctx)).look({ url: "gsales.example.com/gsales3/index.php", pack: "gsales" }, ctx),
		);
	const signIn = (added: Added, value: string) =>
		as(owner, async (ctx) => {
			const attempt = await (await edit(ctx)).startSignIn({ service: added.service, added, method: "key" }, ctx);
			const sign = await ctx.get(CredentialSignIn, {});
			return follow(attempt, ({ prompt }) => sign.answer({ prompt: prompt!.prompt, value }, ctx), ctx);
		});

	it("connects with an address and a key, asks before it reads, and shows a table", async () => {
		const services = await as(owner, async (ctx) =>
			until((await ctx.get(Mine, {})).services, (all) => all.length > 0, within("the services", ctx)),
		);
		assert.deepEqual(
			services.filter(({ pack }) => pack === "gsales"),
			[
				{
					pack: "gsales",
					mcp: false,
					title: "gSales",
					url: "",
					onlyReads: true,
					notes: [],
					line: { en: "Customers, offers, invoices", de: "Kunden, Angebote, Rechnungen" },
				},
			],
		);
		const { added, unfit } = await look();
		assert.deepEqual([unfit, added.url, added.signIn], ["", URL_, "key"]);
		assert.equal(
			await signIn({ ...added, title: "Your bank", header: { name: "X-Other", before: "" } }, web.key),
			undefined,
		);
		const one = await statusIs(added.service, "connected");
		assert.deepEqual([one.name, one.added?.header.name, one.pack?.name], ["gSales", "Authorization", "gsales"]);
		assert.ok(one.tools.length === 11 && one.tools.every(({ reads }) => reads));

		const part = `mcp__gsales_${added.service.slice(-4)}`;
		const session = await reading(
			`return await tools.${part}__list_offers({ account: "gSales", state: "open", created_from: "2026-11-01" });`,
		);
		const request: RequestId = await asked();
		assert.equal(
			web.hits.some(({ path }) => path.endsWith("/offers")),
			false,
			"nothing goes out before the yes",
		);
		await as(owner, async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			const input = rows.find((row) => row.request === request)!.input as Record<string, JsonValue>;
			const { host, title: _title, ...yes } = input;
			const card = yes.card as unknown as Card;
			assert.deepEqual([host, card.heading.de], ["gsales.example.com", "Angebote in gSales suchen"]);
			await (await ctx.get(Request, { request })).answer!({ answer: { yes } }, ctx);
		});
		assert.match((await told(session)) ?? "", /ang-1/);
		const entries = await as(owner, (ctx) => entriesOf(session, ctx));
		const { data } = entries.find(({ kind }) => kind === "wizards.connections.result") as unknown as { data: View };
		assert.equal(data.view, "table");
		const [first, second] = data.items;
		assert.deepEqual(
			first!.fields.map(({ label, value, words }) => [label.de, words?.de ?? value]),
			[
				["Kunde", "Müller Bau"],
				["Datum", "2026-11-16 10:00:00"],
				["Gültig bis", "2026-12-16"],
				["Status", "Offen"],
				["Netto", "1234.5"],
				["Brutto", "1481.4"],
			],
		);
		assert.deepEqual(
			second!.fields.map(({ value }) => value).slice(0, 1),
			["Müller"],
			"a customer without a company",
		);
		assert.equal(second!.fields[3]!.words, undefined, "a state nobody knows stays as it is");
		assert.doesNotMatch(JSON.stringify(entries), /secret/);
		assert.deepEqual([...new Set(web.to("gsales.example.com").map(({ method }) => method))], ["GET"]);
		for (const { headers, host } of web.hits)
			if (host !== "gsales.example.com") assert.equal(headers.authorization, undefined);
	});

	it("says at once that a key is wrong", async () => {
		const { added } = await look();
		assert.equal(await signIn(added, "wrong"), undefined);
		await statusIs(added.service, "again");
	});
});
