// A store version 1 wrote opens with the code now: its conversations stay, on This device.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ConversationId, ConversationKind } from "../contract.ts";
import { harnessesPlugin } from "../plugin.ts";
import { ConversationStore, RowsV1, RowsV2, SavedV1, SavedV2, serveStore } from "../store.ts";

const OldStore = harnessesPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ conversation: ConversationId, saved: SavedV1 })) },
});
const OldStoreV2 = harnessesPlugin.local("store", {
	version: 2,
	params: {},
	members: { put: method(obj({ conversation: ConversationId, saved: SavedV2 })) },
});
const oldFacetV2 = defineFacet((host) => {
	host.serve(OldStoreV2, (_params, self) => {
		const rows = self.table(RowsV2);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(RowsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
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
		await host.load([{ name: "harnesses", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("reads and rewrites the conversations version 1 wrote", async () => {
	const folder = mkdtempSync(join(tmpdir(), "harnesses-store-"));
	const path = join(folder, "store.db");
	const conversation = ids.thing("c1", ConversationKind);
	const saved = {
		harness: "codex" as const,
		folder: "/work",
		session: "s1",
		turn: 1,
		error: "",
		entries: [{ kind: "user" as const, text: "hi" }],
		settings: [],
		chosen: { model: "m" },
	};
	const read = async (host: Host<PiRoamPrincipal>) =>
		(await (await host.get(ConversationStore, {}, context)).rows.one.page({ conversation }, 1, context)).items[0];
	try {
		await on(path, oldFacet as Facet<PiRoamPrincipal>, async (host) => {
			await (await host.get(OldStore, {}, context)).put({ conversation, saved }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				assert.deepEqual(await read(host), saved);
				const store = await host.get(ConversationStore, {}, context);
				await store.save({ conversation, saved: { ...saved, machine: "vps" } }, context);
				assert.equal((await read(host))?.machine, "vps");
			},
		);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

it("reads and rewrites the conversations version 2 wrote, its calls as version 2 stored them", async () => {
	const folder = mkdtempSync(join(tmpdir(), "harnesses-store-"));
	const path = join(folder, "store.db");
	const conversation = ids.thing("c2", ConversationKind);
	const saved = {
		harness: "claude-code" as const,
		machine: "vps",
		folder: "/work",
		session: "s1",
		turn: 1,
		error: "",
		entries: [
			{ kind: "user" as const, text: "hi" },
			{ kind: "tool" as const, call: "t1", title: "Run tests", status: "completed", output: "ok" },
		],
		settings: [],
		chosen: {},
	};
	const read = async (host: Host<PiRoamPrincipal>) =>
		(await (await host.get(ConversationStore, {}, context)).rows.one.page({ conversation }, 1, context)).items[0];
	try {
		await on(path, oldFacetV2 as Facet<PiRoamPrincipal>, async (host) => {
			await (await host.get(OldStoreV2, {}, context)).put({ conversation, saved }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				assert.deepEqual(await read(host), saved);
				const store = await host.get(ConversationStore, {}, context);
				const next = {
					...saved,
					entries: [
						...saved.entries.slice(0, 1),
						{
							kind: "tool" as const,
							call: "t1",
							title: "Run tests",
							tool: "execute" as const,
							status: "done",
							output: "ok",
							input: "{}",
						},
					],
				};
				await store.save({ conversation, saved: next }, context);
				assert.deepEqual(await read(host), next);
			},
		);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});
