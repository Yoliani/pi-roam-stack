// The keys an older version of this plugin stored open with this one. From 0.1.0 a key that was allowed on every other
// machine is allowed on none until the owner says which; from 0.1.2 nothing changes. An older plugin refuses a store of
// this one, whose logins and notes it would remove. On the store file alone; the vault is a stand-in.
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
	PluginError,
	plugin,
	Server,
	sqliteBackend,
	str,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerKey, OneThing, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { EVERYWHERE, type Scope } from "../own.ts";
import { secretsPlugin } from "../plugin.ts";
import { KeyStore, KeysV1, KeysV2, serveStore, WishesV1 } from "../store.ts";

const BOX = "a-machine" as MachineId;
const PLACES: Scope = { kind: "places", places: ["a-project" as WorkspaceId] };
/** The tickets the store said to keep, once for each start. */
const kept: (readonly string[])[] = [];

/** The stand-in vault's values, and what it waits for before it opens one. */
const held = new Map<string, string>();
let opening: (() => Promise<void>) | undefined;

let tickets = 0;
/** Whether the disk is full. */
let failing = false;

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
/** 0.1.2's keys: version 2 of their table. */
const of012 = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(KeysV2);
		return {
			put: ({ key }, ctx) =>
				self.tx(async (tx) => {
					const row = { key, name: "DEMO_KEY", about: "Demo", scope: PLACES, machines: [BOX], token: "ticket" };
					tx.put(rows, { ...row, savedAt: 5 as EpochMs, usedAt: 7 });
					return null;
				}, ctx),
		};
	});
});
const now = defineFacet((host) => {
	const none = () => Promise.reject(new Error("no vault here"));
	const never = ["replace", "seal", "unseal", "stageRecoveryKey", "unstageRecoveryKey"];
	const keepOnly = async ({ tokens }: { readonly tokens?: readonly string[] }) => {
		kept.push(tokens ?? []);
		for (const token of [...held.keys()]) if (!tokens?.includes(token)) held.delete(token);
		return null;
	};
	const put = async ({ value }: { readonly value: Uint8Array }) => {
		const token = held.size === 0 ? "login-ticket" : `ticket-${++tickets}`;
		held.set(token, new TextDecoder().decode(value));
		return token;
	};
	const get = async ({ token }: { readonly token: string }) => {
		await opening?.();
		if (!held.has(token)) throw new PluginError(plugin("pi.secrets").id("item-missing"), "gone");
		return new TextEncoder().encode(held.get(token));
	};
	const remove = async ({ token }: { readonly token: string }) => {
		held.delete(token);
		return null;
	};
	const vault = { ...Object.fromEntries(never.map((method) => [method, none])), get, put, remove, keepOnly };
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
			{ key: "a", name: "DEMO_KEY", about: "Demo", scope: EVERYWHERE, machines: [], savedAt: 5, usedAt: 7, rev: 0 },
		]);
		const wish = { plugin: "acme.reader", name: "DEMO_KEY", workspace: "", why: "Weather" };
		assert.deepEqual(await store.asked({ ask: "an-ask" }, context), wish);
		assert.deepEqual(await store.cards({ plugin: "acme.reader", name: "DEMO_KEY" }, context), []);
	});
	await rm(folder, { recursive: true, force: true });
});

it("reads what 0.1.2 wrote, keeps logins beside it, and is then refused by 0.1.2", async () => {
	const folder = await mkdtemp(join(tmpdir(), "secrets-store-"));
	const path = join(folder, "store.db");
	const put = async (host: Host<PiRoamPrincipal>) =>
		void (await (await host.get(OldStore, {}, context)).put({ key: "a" }, context));
	await on(path, of012, put);
	const row = {
		key: "a",
		name: "DEMO_KEY",
		about: "Demo",
		scope: PLACES,
		machines: [BOX],
		savedAt: 5,
		usedAt: 7,
		rev: 0,
	};
	await on(path, now, async (host) => {
		const store = await host.get(KeyStore, {}, context);
		assert.deepEqual(await store.rows({}, context), [row]);
		const parts = { website: "", username: "ada", password: "demo_password", note: "" };
		await store.addItem({ kind: "login", title: "Shop admin", parts }, context);
	});
	kept.length = 0;
	await on(path, now, async (host) => {
		assert.deepEqual(await (await host.get(KeyStore, {}, context)).rows({}, context), [row]);
	});
	assert.deepEqual(kept, [["ticket", "login-ticket"]], "a start keeps the values of both");
	await assert.rejects(on(path, of012, put), (error: Error) =>
		/newer than the code/.test(`${error.message} ${String(error.cause)}`),
	);
	await rm(folder, { recursive: true, force: true });
});

it("a value that is long in opening: a permission taken back meanwhile counts, and so does a new value", async () => {
	const folder = await mkdtemp(join(tmpdir(), "secrets-store-"));
	const plugin = "acme.reader";
	await on(join(folder, "store.db"), now, async (host) => {
		const store = await host.get(KeyStore, {}, context);
		const made = { name: "DEMO_KEY", value: "demo_first_value", about: "", scope: EVERYWHERE };
		const saved = await store.add({ ...made, plugin }, context);
		assert.ok(saved.kind === "saved");
		const { key } = saved;
		const during = (act: () => Promise<unknown>) => {
			opening = async () => {
				opening = undefined;
				await act();
			};
			return store.readFor({ key, plugin }, context);
		};
		const replace = { key, value: "demo_second_value" };
		assert.equal(await during(() => store.replace({ ...replace, rev: 0 }, context)), "demo_second_value");
		assert.equal(await during(() => store.disallow({ key, plugin }, context)), null);
		assert.deepEqual(await store.replace({ ...replace, value: "demo_third_value", rev: 1 }, context), {
			kind: "changed",
		});
		assert.equal(await store.read({ key }, context), "demo_second_value");
		assert.equal([...held.values()].filter((value) => value.startsWith("demo_")).length, 1, "no other is left");
	});
	await rm(folder, { recursive: true, force: true });
});

for (const what of ["key", "login"] as const)
	it(`a change of a ${what}'s value that the disk refuses costs neither value; one that is done leaves one`, async () => {
		held.clear();
		const folder = await mkdtemp(join(tmpdir(), "secrets-store-"));
		const path = join(folder, "store.db");
		const texts = { website: "", username: "ada", note: "" };
		let key = "";
		const change = async (host: Host<PiRoamPrincipal>, rev: number, value: string) => {
			const store = await host.get(KeyStore, {}, context);
			return what === "key"
				? store.replace({ key, rev, value }, context)
				: store.changeItem({ key, rev, title: "Shop admin", ...texts, password: value }, context);
		};
		const read = async (host: Host<PiRoamPrincipal>) => {
			const store = await host.get(KeyStore, {}, context);
			return what === "key" ? store.read({ key }, context) : store.readPart({ key, part: "password" }, context);
		};
		await on(path, now, async (host) => {
			const store = await host.get(KeyStore, {}, context);
			const parts = { ...texts, password: "demo_first_value" };
			const saved =
				what === "key"
					? await store.add({ name: "DEMO_KEY", value: "demo_first_value", about: "", scope: EVERYWHERE }, context)
					: await store.addItem({ kind: "login", title: "Shop admin", parts }, context);
			assert.ok("key" in saved);
			key = saved.key;
			assert.equal((await change(host, 0, "demo_second_value")).kind, "saved");
			assert.deepEqual(await change(host, 0, "demo_third_value"), { kind: "changed" });
			assert.equal(held.size, 1, "neither the old one nor the refused one is left");
		});
		await on(
			path,
			now,
			async (host) => {
				failing = true;
				try {
					await assert.rejects(change(host, 1, "demo_third_value"));
				} finally {
					failing = false;
				}
			},
			"the disk is full",
		);
		assert.equal(held.size, 2, "nobody knows for sure which one the row names");
		await on(path, now, async (host) => assert.equal(await read(host), "demo_second_value"));
		assert.equal(held.size, 1, "the start knows");
		await rm(folder, { recursive: true, force: true });
	});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
	refusedToWrite?: string,
) {
	const store = await openStore(sqliteBackend(await database(path)), context);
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
	assert.equal(errors.length > 0, refusedToWrite !== undefined, errors.join());
}

/** The database at `path`, whose commits fail as those of a full disk while `failing`. */
async function database(path: string) {
	const real = await openNodeSqliteDatabase(path);
	return new Proxy(real, {
		get: (target, name) => {
			const member = Reflect.get(target, name) as unknown;
			if (typeof member !== "function") return member;
			if (name !== "transaction") return member.bind(target);
			return async (work: (...args: unknown[]) => unknown) =>
				member.call(target, async (...args: unknown[]) => {
					const done = await work(...args);
					if (failing) throw new Error("the disk is full");
					return done;
				});
		},
	});
}
