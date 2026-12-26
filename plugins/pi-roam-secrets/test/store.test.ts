// The keys an older version of this plugin stored open with this one: a key that was allowed on every other machine is
// allowed on none until the owner says which, and nothing else changes. On the store file alone; the vault is a stand-in.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type EpochMs,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OneThing, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { EVERYWHERE } from "../own.ts";
import { secretsPlugin } from "../plugin.ts";
import { KeyStore, KeysV1, serveStore, WishesV1 } from "../store.ts";

/** Version 1 writes through an object of the store's own name, so the table is the same one. */
const OldStore = secretsPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ key: str() })) },
});
const old = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(KeysV1);
		const wishes = self.table(WishesV1);
		return {
			put: ({ key }, ctx) =>
				self.tx(async (tx) => {
					const row = {
						key,
						name: "DEMO_KEY",
						about: "Demo",
						scope: EVERYWHERE,
						elsewhere: true,
						token: "ticket",
					};
					tx.put(rows, { ...row, savedAt: 5 as EpochMs, usedAt: 7 });
					const wish = { plugin: "acme.reader", name: "DEMO_KEY", workspace: "" as const, why: "Weather" };
					tx.put(wishes, { ...wish, ask: "an-ask", refused: false });
					return null;
				}, ctx),
		};
	});
});
const now = defineFacet((host) => {
	const none = () => Promise.reject(new Error("no vault here"));
	const never = ["put", "get", "replace", "remove", "seal", "unseal", "stageRecoveryKey", "unstageRecoveryKey"];
	const vault = { ...Object.fromEntries(never.map((method) => [method, none])), keepOnly: async () => null };
	host.serve(Secrets, () => vault as never);
	host.serve(OneThing, (_params, self) => ({
		thing: self.derive([self.writable("a-thing" as ThingId)], ([thing]) => thing),
	}));
	serveStore(host);
});

it("reads what version 1 wrote: a key, and what a plugin asked for", async () => {
	const folder = await mkdtemp(join(tmpdir(), "secrets-store-"));
	const path = join(folder, "store.db");
	await on(path, old, async (host) => void (await (await host.get(OldStore, {}, context)).put({ key: "a" }, context)));
	await on(path, now, async (host) => {
		const store = await host.get(KeyStore, {}, context);
		const rows = await store.rows({}, context);
		assert.deepEqual(rows, [
			{ key: "a", name: "DEMO_KEY", about: "Demo", scope: EVERYWHERE, machines: [], savedAt: 5, usedAt: 7 },
		]);
		const wish = { plugin: "acme.reader", name: "DEMO_KEY", workspace: "", why: "Weather" };
		assert.deepEqual(await store.asked({ ask: "an-ask" }, context), wish);
		assert.deepEqual(await store.cards({ plugin: "acme.reader", name: "DEMO_KEY" }, context), []);
	});
	await rm(folder, { recursive: true, force: true });
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const errors: string[] = [];
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => errors.push(error.kind),
	});
	try {
		await host.load([{ name: "secrets", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
	assert.deepEqual(errors, []);
}
