// What Pi keeps from one version to the next: a store the first version wrote opens with this one.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type FacetHost,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	type Schema,
	Server,
	type Static,
	schemaFingerprint,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { AccountId } from "../activity.ts";
import { Added, AddedV1, AddedV2 } from "../added.ts";
import { connectionsPlugin } from "../plugin.ts";
import { ApprovalRequest, ConnectRequest, ConsentRequest } from "../requests.ts";
import { Rule, ToolRule } from "../rules.ts";
import { AccountRow, AccountTableV1, Book, PERSONAL, serveBook } from "../server/book.ts";
import type { ServiceId } from "../services.ts";

const OldBook = connectionsPlugin.local("book", {
	version: 1,
	params: {},
	members: { put: method(obj({ row: AccountRow })) },
});
const old = defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	host.serve(OldBook, (_params, self) => {
		const accounts = self.table(AccountTableV1);
		return {
			put: ({ row: { added, ...row } }, ctx) =>
				self.tx(async (tx) => {
					tx.put(accounts, { ...row, added: added as Static<typeof AddedV1> | null });
					return null;
				}, ctx),
		};
	});
});

async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(JSON.stringify(error)),
	});
	try {
		await host.load([{ name: "edgardo.connections", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("keeps the accounts and rules of the first version", async () => {
	const folder = await mkdtemp(join(tmpdir(), "connections-"));
	const path = join(folder, "store.db");
	const added = {
		service: "added-1" as ServiceId,
		title: "Notion",
		url: "https://mcp.notion.com/mcp",
		from: "notion.com",
		signIn: "oauth" as const,
		header: { name: "Authorization", before: "Bearer " },
	};
	const row: AccountRow = {
		account: "a1" as AccountId,
		place: PERSONAL,
		owner: "",
		by: "",
		service: added.service,
		name: "Notion",
		token: "t",
		standard: true,
		claimed: true,
		since: epochNow(),
		added,
		rules: {},
		toolRules: { search: { rule: "allow", mark: "m" } },
	};
	const gmail: AccountRow = { ...row, account: "a2" as AccountId, service: "gmail", added: null, toolRules: {} };
	try {
		await on(path, old, async (host) => {
			const book = await host.get(OldBook, {}, context);
			for (const one of [row, gmail]) await book.put({ row: one }, context);
		});
		await on(path, defineFacet(serveBook), async (host) => {
			const book = await host.get(Book, {}, context);
			assert.deepEqual(await book.read({ account: row.account }, context), row);
			assert.deepEqual(await book.read({ account: gmail.account }, context), gmail);
			await book.setStandard({ account: row.account }, context);
			assert.deepEqual((await book.read({ account: row.account }, context))?.added, added);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

// A change here needs a higher version and a step from the one before; then its line changes with it.
it("changes no stored shape without a new version", () => {
	const of = (schema: Schema) => schemaFingerprint(schema, "it").slice(0, 12);
	const kept = {
		"added, version 1": of(AddedV1),
		"added, version 2": of(AddedV2),
		"added, version 3": of(Added),
		"rule, version 1": of(Rule),
		"tool rule, version 1": of(ToolRule),
		[`approval, version ${ApprovalRequest.version}`]: ApprovalRequest.fingerprint.slice(0, 12),
		[`consent, version ${ConsentRequest.version}`]: ConsentRequest.fingerprint.slice(0, 12),
		[`connect, version ${ConnectRequest.version}`]: ConnectRequest.fingerprint.slice(0, 12),
	};
	assert.deepEqual(kept, {
		"added, version 1": "5d98525711f1",
		"added, version 2": "46c05e9e7978",
		"added, version 3": "49221d9395ce",
		"rule, version 1": "b379813b40de",
		"tool rule, version 1": "340ac69ed836",
		"approval, version 3": "a2cae52f47b1",
		"consent, version 8": "00aef408e80c",
		"connect, version 1": "e2c6bc9af63b",
	});
});
