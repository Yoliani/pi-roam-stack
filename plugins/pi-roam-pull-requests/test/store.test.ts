// What is kept per session, on a store file: the links version 0.1 kept are still there beside what came since.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { PullRef } from "../contract.ts";
import { pullsPlugin } from "../plugin.ts";
import { keyOf } from "../refs.ts";
import { Links, LinksStore, serveLinks } from "../store.ts";

const session = ids.session("s1");
const other = ids.session("s2");
const ref = (number: number): PullRef => ({ host: "github.com", owner: "acme", repo: "shop", number });

/** Version 0.1's store, as far as it wrote: it had `links` alone. */
const OldStore = pullsPlugin.local("links-store", {
	version: 1,
	params: {},
	members: { link: method(obj({ session: SessionId, ref: PullRef })) },
});
const old = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const links = self.table(Links);
		return {
			link: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					tx.put(links, { session, pull: keyOf(ref), ref, at: epochNow() });
					return null;
				}, ctx),
		};
	});
});
const now = defineFacet((host) => serveLinks(host));

let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "pulls-store-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function on(facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(folder, "store.db"))), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "pulls", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("keeps the links version 0.1 had, and beside them those a branch had", async () => {
	await on(old, async (host) => {
		await (await host.get(OldStore, {}, context)).link({ session, ref: ref(1) }, context);
	});
	await on(now, async (host) => {
		const links = await host.get(LinksStore, {}, context);
		assert.deepEqual(await links.of({ session }, context), { linked: [ref(1)], worked: [] });
		await links.keep({ session, ref: ref(2) }, context);
		await links.keep({ session, ref: ref(2) }, context);
		assert.deepEqual(await links.of({ session }, context), { linked: [ref(1)], worked: [ref(2)] });
	});
});

it("adds watches to version 0.1's data, ends one with what it is of, and keeps nothing for one that ended", async () => {
	const seen = { ids: ["a"], told: [] };
	await on(old, async (host) => {
		await (await host.get(OldStore, {}, context)).link({ session, ref: ref(1) }, context);
	});
	await on(now, async (host) => {
		const links = await host.get(LinksStore, {}, context);
		assert.deepEqual(await links.watches({}, context), []);
		for (const number of [1, 2]) await links.watch({ session, ref: ref(number), seen }, context);
		await links.watch({ session: other, ref: ref(1), seen }, context);
		// One of no branch and no link stays the session's, so it can be turned off.
		assert.deepEqual(await links.of({ session }, context), { linked: [ref(1)], worked: [ref(2)] });
		const [first] = await links.watches({}, context);
		const { at } = first!;
		await links.saw({ session, ref: ref(1), at, seen: { ...seen, ids: ["a", "b"] } }, context);
		assert.deepEqual(
			(await links.watches({}, context)).find(
				(row) => row.at === at && row.session === session && row.ref.number === 1,
			)?.seen.ids,
			["a", "b"],
		);
		await links.unlink({ session, ref: ref(1) }, context);
		await links.saw({ session, ref: ref(1), at, seen }, context);
		assert.deepEqual(await links.watched({ session }, context), [keyOf(ref(2))]);
		await links.forget({ session }, context);
		assert.deepEqual(await links.watched({ session }, context), []);
		assert.equal((await links.watched({ session: other }, context)).length, 1);
	});
});

it("takes one off wherever it is kept, and forgets a session that is gone, no other", async () => {
	await on(now, async (host) => {
		const links = await host.get(LinksStore, {}, context);
		for (const at of [session, other]) {
			await links.link({ session: at, ref: ref(1) }, context);
			await links.keep({ session: at, ref: ref(1) }, context);
			await links.keep({ session: at, ref: ref(2) }, context);
		}
		await links.unlink({ session, ref: ref(1) }, context);
		assert.deepEqual(await links.of({ session }, context), { linked: [], worked: [ref(2)] });
		await links.forget({ session }, context);
		assert.deepEqual(await links.of({ session }, context), { linked: [], worked: [] });
		const left = await links.of({ session: other }, context);
		assert.deepEqual([left.linked.length, left.worked.length], [1, 2]);
	});
});
