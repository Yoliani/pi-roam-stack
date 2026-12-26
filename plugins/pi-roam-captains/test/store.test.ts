// The captains' store opened as the version before wrote it.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochOf,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CaptainSummary, CrewId, CrewKind } from "../contract.ts";
import { textOf } from "../held.ts";
import { captainsPlugin } from "../plugin.ts";
import { CaptainStore, Captains, CaptainsV1, CaptainsV2, HELD_MAX, Started, serveStore } from "../store.ts";

// Under the store's own name, so its table is the same one.
const OldStore = captainsPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ captain: WorkspaceId, crew: CrewId, session: SessionId, face: str() })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const captains = self.table(CaptainsV2);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, { ...row, name: "Web", purpose: "", files: null, greeted: true, about: "Forms" });
					return null;
				}, ctx),
		};
	});
});

/** Runs `work` on a host with `facet` over the store file at `path`. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "captains", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

/** As `oldFacet`, by the first version, which had no face. */
const firstFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const captains = self.table(CaptainsV1);
		return {
			put: ({ face: _face, ...row }, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, { ...row, name: "Web", purpose: "", files: FILES, greeted: true, about: "Forms" });
					return null;
				}, ctx),
		};
	});
});

const FILES = {
	rules: ids.thing("d1", DocumentKind),
	crewRules: ids.thing("d2", DocumentKind),
	plan: ids.thing("d3", DocumentKind),
};

it("opens the captains version 1 wrote, with their chat, documents and line, and no face of their own", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const old = { captain: ids.workspace("w1"), crew: ids.thing("t1", CrewKind), session: ids.session("s1") };
	try {
		await on(path, firstFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put({ ...old, face: "" }, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await host.get(CaptainStore, {}, context);
			const kept = { ...old, name: "Web", purpose: "", files: FILES, greeted: true, about: "Forms" };
			assert.deepEqual(await store.of({ captain: old.captain }, context), { ...kept, face: "", crewLimit: 4 });
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("reads the row version 1 published, without a face", () => {
	const old = { session: ids.session("s1"), about: "Forms" };
	assert.deepEqual(CaptainSummary.migrate!(old, 1), { ...old, face: "" });
});

it("opens the captains version 2 wrote, each with the limit of four", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const old = {
		captain: ids.workspace("w1"),
		crew: ids.thing("t1", CrewKind),
		session: ids.session("s1"),
		face: "drawn:3",
	};
	try {
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(old, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await host.get(CaptainStore, {}, context);
			const kept = { ...old, name: "Web", purpose: "", files: null, greeted: true, about: "Forms" };
			assert.deepEqual(await store.of({ captain: old.captain }, context), { ...kept, crewLimit: 4 });
			assert.deepEqual(await store.startedOf({ sessions: [old.session] }, context), []);
			await store.setLimit({ crew: old.crew, limit: 9 }, context);
			assert.equal((await store.of({ captain: old.captain }, context))?.crewLimit, 9);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

/** As `oldFacet`, by version 0.5.0, which kept no reports. */
const beforeHeld = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const captains = self.table(Captains);
		const started = self.table(Started);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, { ...row, ...MADE, crewLimit: 7 });
					tx.put(started, { session: ids.session("s2"), crew: row.crew, role: "worker", startedAt: epochOf(5) });
					return null;
				}, ctx),
		};
	});
});
const MADE = { name: "Web", purpose: "", files: FILES, greeted: true, about: "Forms" };

const captain = ids.workspace("w1");
const report = (run: number, text = `Report ${run}`) => ({
	captain,
	session: ids.session("s2"),
	run: String(run),
	name: "Helper",
	text,
	heldAt: epochOf(run),
});

/** Every report kept for the captain, taken out as a delivery takes them. */
async function taken(store: Awaited<ReturnType<typeof storeOf>>) {
	const rows = [];
	for (let row = await store.firstHeld({ captain }, context); row !== null; ) {
		rows.push(row);
		await store.dropHeld({ captain, seq: row.seq }, context);
		row = await store.firstHeld({ captain }, context);
	}
	return rows;
}
const storeOf = (host: Host<PiRoamPrincipal>) => host.get(CaptainStore, {}, context);

it("opens the store 0.5.0 wrote, and keeps reports in it: in order, once each, over a restart", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const old = { captain, crew: ids.thing("t1", CrewKind), session: ids.session("s1"), face: "drawn:3" };
	try {
		await on(path, beforeHeld, async (host) => {
			await (await host.get(OldStore, {}, context)).put(old, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.deepEqual(await store.of({ captain }, context), { ...old, ...MADE, crewLimit: 7 });
			assert.equal((await store.startedOf({ sessions: [ids.session("s2")] }, context))[0]?.role, "worker");
			assert.deepEqual(await store.heldFor({}, context), []);
			await Promise.all([1, 2, 1, 3].map((run) => store.hold(report(run), context)));
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.deepEqual(await store.heldFor({}, context), [captain]);
			const rows = await taken(store);
			assert.deepEqual(
				rows.map(({ text, before }) => [text, before]),
				[
					["Report 1", 0],
					["Report 2", 0],
					["Report 3", 0],
				],
			);
			await store.hold(report(4), context);
			await store.remove({ crew: old.crew }, context);
			assert.deepEqual(await store.heldFor({}, context), [], "gone with its captain");
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("keeps the newest reports within its limits, the oldest of them saying how many are gone", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	try {
		await on(join(folder, "store.db"), defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			for (let run = 1; run <= HELD_MAX.reports + 10; run++) await store.hold(report(run), context);
			const many = await taken(store);
			assert.equal(many.length, HELD_MAX.reports);
			assert.deepEqual([many[0]?.text, many[0]?.before, many[1]?.before], ["Report 11", 10, 0]);
			assert.equal(many.at(-1)?.text, `Report ${HELD_MAX.reports + 10}`);
			const long = "x".repeat(HELD_MAX.characters / 4);
			for (let run = 1; run <= 6; run++) await store.hold(report(run, long), context);
			const large = await taken(store);
			assert.deepEqual(
				large.map(({ run, before }) => [run, before]),
				[
					["3", 2],
					["4", 0],
					["5", 0],
					["6", 0],
				],
			);
			await store.hold(report(1, "x".repeat(HELD_MAX.characters + 1)), context);
			assert.equal((await taken(store)).length, 1, "one alone always stays");
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("tells the captain since when a report is kept, and how many before it are gone", () => {
	const row = { ...report(1), seq: 1, before: 0 };
	assert.equal(textOf(row), "[Kept for you since 1970-01-01T00:00:00.001Z: your chat was away.]\nReport 1");
	assert.match(textOf({ ...row, before: 1 }), /^\[1 earlier report was left out/);
	assert.match(textOf({ ...row, before: 12 }), /^\[12 earlier reports were left out.*crew__read/);
});
