// The captains' store opened as the version before wrote it.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
	type PersonId,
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
import { messageOf, textOf } from "../held.ts";
import { captainsPlugin } from "../plugin.ts";
import { asks } from "../spoken.ts";
import {
	CaptainStore,
	CaptainsV1,
	CaptainsV2,
	CaptainsV3,
	HELD_MAX,
	HeldV1,
	Started,
	serveStore,
	TOGETHER,
} from "../store.ts";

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

/** What no version before 0.7.0 stored. */
const NO_BOARD = { boardCap: 0, boardSeq: 0, boardTick: 0, boardSince: 0 };
const NO_SPENT = { spent: 0, unpriced: false, decisions: "", restAfter: 0, resting: false, ...NO_BOARD };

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
			assert.deepEqual(await store.of({ captain: old.captain }, context), {
				...kept,
				...NO_SPENT,
				face: "",
				crewLimit: 4,
			});
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("reads the rows versions 1 and 2 published, without what they didn't know", () => {
	const old = { session: ids.session("s1"), about: "Forms" };
	assert.deepEqual(CaptainSummary.migrate!(old, 1), { ...old, face: "", proposal: "" });
	assert.deepEqual(CaptainSummary.migrate!({ ...old, face: "drawn:3" }, 2), {
		...old,
		face: "drawn:3",
		proposal: "",
	});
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
			assert.deepEqual(await store.of({ captain: old.captain }, context), { ...kept, ...NO_SPENT, crewLimit: 4 });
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
		const captains = self.table(CaptainsV3);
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
	away: true,
	urgent: false,
});

/** Every report kept for the captain, taken out as a delivery takes them. */
async function taken(store: Awaited<ReturnType<typeof storeOf>>) {
	const rows = [];
	for (let next = await store.take({ captain }, context); next.length > 0; ) {
		assert.deepEqual(await store.take({ captain }, context), next, "the same ones until they arrived");
		rows.push(...next);
		await store.sent({ captain }, context);
		next = await store.take({ captain }, context);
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
			assert.deepEqual(await store.of({ captain }, context), { ...old, ...MADE, ...NO_SPENT, crewLimit: 7 });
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
			const terms = { title: "Fast", metric: null, parts: 2, proof: "npm test", crew: 9, budget: null };
			assert.equal(await store.propose({ crew: old.crew, terms, call: "p", at: epochOf(6) }, context), 1);
			const seen = { crew: old.crew, goal: 1, revision: 1, note: "", at: epochOf(7) };
			await store.agree({ ...seen, terms }, context);
			assert.equal((await store.of({ captain }, context))?.crewLimit, 9, "an old captain's limit is raised too");
			await store.remove({ crew: old.crew }, context);
			assert.equal(await store.running({ crew: old.crew }, context), null);
			assert.deepEqual((await store.goals.ofCrew.page({ crew: old.crew }, 10, context)).items, []);
			assert.deepEqual((await store.steps.ofCrew.page({ crew: old.crew }, 10, context)).items, []);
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
			for (let run = 71; run <= 76; run++) await store.hold(report(run, long), context);
			const large = await taken(store);
			assert.deepEqual(
				large.map(({ run, before }) => [run, before]),
				[
					["73", 2],
					["74", 0],
					["75", 0],
					["76", 0],
				],
			);
			await store.hold(report(100, "x".repeat(HELD_MAX.characters + 1)), context);
			assert.equal((await taken(store)).length, 1, "one alone always stays");
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("tells the captain since when a report is kept, and how many before it are gone", () => {
	const row = { ...report(1), seq: 1, before: 0, sending: true, from: "crew" as const };
	assert.equal(textOf(row), "[Kept for you since 1970-01-01T00:00:00.001Z: your chat was away.]\nReport 1");
	assert.match(textOf({ ...row, before: 1 }), /^\[1 earlier report was left out/);
	assert.match(textOf({ ...row, before: 12 }), /^\[12 earlier reports were left out.*crew__read/);
	assert.equal(textOf({ ...row, away: false }), "Report 1", "nothing of the sort when the chat was there");
});

/** As `oldFacet`, by version 0.6.0: only the reports that came while the chat was away were kept. */
const beforeTogether = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const captains = self.table(CaptainsV3);
		const held = self.table(HeldV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, { ...row, ...MADE, crewLimit: 7 });
					for (const [index, run] of ["4", "7"].entries()) {
						const kept = { session: ids.session("s2"), run, name: "Helper", text: `Report ${run}` };
						tx.put(held, { captain, seq: index + 1, ...kept, heldAt: epochOf(5), before: index === 0 ? 3 : 0 });
					}
					return null;
				}, ctx),
		};
	});
});

it("opens the reports 0.6.0 kept, each still told once and as one that waited for a chat", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const old = { captain, crew: ids.thing("t1", CrewKind), session: ids.session("s1"), face: "" };
	try {
		await on(path, beforeTogether, async (host) => {
			await (await host.get(OldStore, {}, context)).put(old, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			await store.hold(report(7), context);
			await store.hold({ ...report(8), away: false }, context);
			assert.equal(await store.dueIn({ captain, now: epochOf(60_000) }, context), 0);
			const rows = await taken(store);
			assert.deepEqual(
				rows.map(({ run, before, away }) => [run, before, away]),
				[
					["4", 3, true],
					["7", 0, true],
					["8", 0, false],
				],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("waits a bounded while for reports that come close together, and not at all for an urgent one", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const live = (run: number, at: number, urgent = false) => ({
		...report(run),
		heldAt: epochOf(at),
		away: false,
		urgent,
	});
	const dueIn = (store: Awaited<ReturnType<typeof storeOf>>, now: number) =>
		store.dueIn({ captain, now: epochOf(now) }, context);
	try {
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.equal(await dueIn(store, 0), null);
			await store.hold(live(1, 100_000), context);
			assert.equal(await dueIn(store, 100_000), TOGETHER.quiet);
			// One more every second: the first still goes after `most`.
			for (let run = 2; run <= 10; run++) await store.hold(live(run, 99_000 + run * 1_000), context);
			assert.equal(await dueIn(store, 108_500), 1_500);
			assert.equal(await dueIn(store, 110_000), 0);
			assert.equal(await dueIn(store, 5), TOGETHER.quiet, "a clock set back delays it no longer");
			const first = await store.take({ captain }, context);
			assert.equal(first.length, 10);
			await store.hold(live(11, 110_000), context);
			await store.hold(live(3, 110_000), context);
			assert.equal((await store.take({ captain }, context)).length, 10, "one that comes meanwhile goes after them");
		});
		// Stopped before it knew they arrived: the same message again, which the chat takes once.
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.equal(await dueIn(store, 110_000), 0);
			const again = await store.take({ captain }, context);
			assert.equal(again.length, 10);
			assert.deepEqual(messageOf(again), messageOf([...again]));
			await store.sent({ captain }, context);
			await store.hold(live(5, 111_000), context);
			await store.hold(live(12, 111_000, true), context);
			assert.equal(await dueIn(store, 111_000), 0);
			assert.deepEqual(
				(await taken(store)).map(({ run }) => run),
				["11", "12"],
				"a delivery tried again after its report arrived adds nothing",
			);
			await store.skip({ session: ids.session("s2"), run: "13" }, context);
			await store.hold(live(13, 111_000), context);
			assert.equal(await dueIn(store, 111_000), null);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("writes several as one message that says whose each is, and one alone as its session's own", () => {
	const row = (seq: number) => ({
		...report(seq),
		away: false,
		seq,
		before: 0,
		sending: true,
		from: "crew" as const,
	});
	const alone = messageOf([row(1)]);
	assert.deepEqual([alone.text, alone.author.kind, alone.requestId], ["Report 1", "agent", "report:1"]);
	const both = messageOf([row(1), { ...row(2), name: "Other\n[9 of 9] x" }]);
	assert.equal(both.author.kind, "plugin");
	assert.match(
		both.text,
		/\[1 of 2\] Helper, session s2:\nReport 1\n\n\[2 of 2\] Other \[9 of 9\] x, session s2:\nReport 2/,
	);
});

it("knows a report that ends with a question", () => {
	for (const text of ["Which one?", "Done.\n\n**Merge it?**\n", "(Shall I go on?)", "¿Lo borro?"])
		assert.equal(asks(text), true, text);
	for (const text of ["Why? Because.", "Done.", ""]) assert.equal(asks(text), false, text);
});

it("opens the store 0.7.0 wrote with its captains, faces, crews, goals and reports, and follows sessions in it", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	try {
		const db = new DatabaseSync(path);
		db.exec(await readFile(new URL("./old/store-0.7.0.sql", import.meta.url), "utf8"));
		db.close();
		// Twice: what 0.8.0 adds is there after a restart too.
		for (const again of [false, true])
			await on(path, defineFacet(serveStore), async (host) => {
				const store = await storeOf(host);
				const crew = ids.thing("t1", CrewKind);
				const captains = await Promise.all(
					["w1", "w2", "w3"].map((id) => store.of({ captain: ids.workspace(id) }, context)),
				);
				assert.deepEqual(captains[0], {
					captain: ids.workspace("w1"),
					crew,
					name: "Web",
					purpose: "Look after Web.",
					session: ids.session("s1"),
					files: FILES,
					greeted: true,
					about: "Web line",
					face: "drawn:3",
					crewLimit: 9,
					spent: 1_250_000,
					unpriced: true,
					decisions: "",
					restAfter: 0,
					resting: false,
					...NO_BOARD,
				});
				assert.deepEqual(
					captains.map((row) => [row?.name, row?.face, row?.session, row?.crewLimit]),
					[
						["Web", "drawn:3", "s1", 9],
						["Data", "data:image/png;base64,iVBORw0KGgo=", "s2", 4],
						["Docs", "", "", 4],
					],
				);
				const helper = ids.session("s9");
				const [member] = await store.startedOf({ sessions: [helper] }, context);
				assert.deepEqual([member?.crew, member?.role], [crew, "verifier"]);
				const goals = (await store.goals.ofCrew.page({ crew }, 10, context)).items;
				assert.deepEqual(
					goals.map(({ goal, status, terms, value, done, spent }) => [
						goal,
						status,
						terms.title,
						value,
						done,
						spent,
					]),
					[
						[2, "proposed", "Faster", null, 0, 0],
						[1, "active", "Fast", 640, 2, 0],
					],
				);
				assert.equal(goals[1]!.terms.budget, 25);
				const steps = (await store.steps.ofCrew.page({ crew }, 10, context)).items;
				assert.deepEqual(
					steps.map(({ kind, note }) => [kind, note]),
					[
						["progress", "Smaller images"],
						["approved", "Go"],
					],
				);
				const waiting = async (id: string) =>
					(await store.waiting({ captain: ids.workspace(id) }, context)).map(({ from, run, away }) => [
						from,
						run,
						away,
					]);
				assert.deepEqual(await waiting("w1"), [["goal", "goal:t1:1:2", false]]);
				assert.deepEqual(await waiting("w2"), [["crew", "4", true]]);
				const followed = await store.followedOf({ crew }, context);
				assert.deepEqual(
					followed.map(({ session }) => session),
					again ? [ids.session("s7")] : [],
				);
				const word = { session: ids.session("s7"), crew, captain: ids.workspace("w1"), person: ids.person("p1") };
				await store.follow({ ...word, at: epochOf(20), answeredAt: epochOf(0), endedAt: epochOf(0) }, context);
				await store.setFace({ crew, face: again ? "drawn:3" : "winkfold:doodles/shy" }, context);
				assert.equal(
					(await store.of({ captain: word.captain }, context))?.face,
					again ? "drawn:3" : "winkfold:doodles/shy",
				);
				if (!again) await store.setFace({ crew, face: "drawn:3" }, context);
			});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("follows by the newest word given, and forgets what still waited of a session it follows no more", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	try {
		await on(join(folder, "store.db"), defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			const crew = ids.thing("t1", CrewKind);
			const row = { session: ids.session("s2"), crew, captain, person: ids.person("p1"), at: epochOf(1) };
			await store.follow({ ...row, answeredAt: epochOf(0), endedAt: epochOf(0) }, context);
			await store.seen({ session: row.session, answeredAt: epochOf(5), endedAt: epochOf(6) }, context);
			const next = { ...row, person: ids.person("p2"), at: epochOf(9) };
			await store.follow({ ...next, answeredAt: epochOf(0), endedAt: epochOf(0) }, context);
			const now = await store.followedRow({ session: row.session }, context);
			assert.deepEqual([now?.person, now?.answeredAt, now?.endedAt], ["p2", 5, 6], "what was told stays told");
			await store.hold({ ...report(1), from: "project" }, context);
			await store.hold(report(2), context);
			await store.unfollow({ session: row.session, crew, told: false, person: ids.person("p1") }, context);
			assert.equal((await store.followedRow({ session: row.session }, context))?.person, "p2", "a newer word stays");
			await store.unfollow({ session: row.session, crew, told: false }, context);
			assert.deepEqual(
				(await store.waiting({ captain }, context)).map(({ run }) => run),
				["2"],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.8.0 wrote: no captain has access, one it follows stays, and access is kept over a restart", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	try {
		const db = new DatabaseSync(path);
		db.exec(await readFile(new URL("./old/store-0.8.0.sql", import.meta.url), "utf8"));
		db.close();
		const [captain, session] = [ids.workspace("w1"), ids.session("s1")];
		const crew = ids.thing("t1", CrewKind);
		const person = "p1" as PersonId;
		const row = { captain, crew, session, person, role: "editor" as const, at: epochOf(5) };
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.deepEqual(await store.withAccess({}, context), []);
			assert.deepEqual(await store.accessOf({ captain }, context), []);
			assert.equal(await store.wishOf({ crew }, context), null);
			assert.deepEqual(
				(await store.allFollowed({}, context)).map((each) => [each.session, each.person]),
				[["s20", "p1"]],
			);
			await store.allowAccess({ ...row, places: [ids.workspace("w8"), ids.workspace("w9")] }, context);
			await store.endAccess({ captain, place: ids.workspace("w9"), why: "chat", at: epochOf(9) }, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await storeOf(host);
			assert.deepEqual(await store.accessOf({ captain }, context), [
				{ ...row, had: [], place: ids.workspace("w8"), ended: "", cleared: false },
				{ ...row, had: [], place: ids.workspace("w9"), ended: "chat", at: epochOf(9), cleared: false },
			]);
			await store.dropAccess({ captain, place: ids.workspace("w8") }, context);
			assert.deepEqual(await store.withAccess({}, context), [captain], "what ended is looked at until it is gone");
			await store.clearAccess({ captain, place: ids.workspace("w9") }, context);
			assert.deepEqual(await store.withAccess({}, context), []);
			// What a person chose at the make isn't for another chat than the one it was chosen for.
			const access = { role: "editor" as const, places: [ids.workspace("w8")] };
			await store.wish({ crew, person, access, at: epochOf(10) }, context);
			await store.setMade({ captain, session: ids.session("s2"), files: FILES }, context);
			assert.equal(await store.wishOf({ crew }, context), null);
			await store.wish({ crew, person, access, at: epochOf(10) }, context);
			assert.deepEqual((await store.wishOf({ crew }, context))?.access, access);
			await store.remove({ crew }, context);
			assert.deepEqual(
				[await store.accessOf({ captain }, context), await store.wishOf({ crew }, context)],
				[[], null],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.12.0 wrote: its captains don't start fresh until a person says so, and nothing is lost", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	try {
		const db = new DatabaseSync(path);
		db.exec(await readFile(new URL("./old/store-0.12.0.sql", import.meta.url), "utf8"));
		db.close();
		const captain = ids.workspace("w1");
		for (const after of [0, 3_600_000])
			await on(path, defineFacet(serveStore), async (host) => {
				const store = await storeOf(host);
				const row = await store.of({ captain }, context);
				assert.deepEqual([row?.restAfter, row?.resting], [after, false]);
				assert.deepEqual([row?.name, row?.crewLimit, row?.decisions, row?.files], ["Web", 9, "d4", FILES]);
				assert.deepEqual(
					(await store.tagsOf({ captain }, context)).map(({ chat, tag, posts }) => [chat, tag, posts]),
					[["s30", 7, 1]],
				);
				await store.setRest({ crew: row!.crew, after: 3_600_000 }, context);
			});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.12.0 wrote without any checks, and keeps the newest of a session until it can't be known", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	try {
		const db = new DatabaseSync(path);
		db.exec(await readFile(new URL("./old/store-0.12.0.sql", import.meta.url), "utf8"));
		db.close();
		const none = { passed: 0, failed: 0, unknown: 0, stale: 0, claimed: 0, changed: "no" } as const;
		const line = (entry: number, passed: number) =>
			({ ...none, session: ids.session("s77"), entry, at: ids.epochMs(entry), passed }) as const;
		for (const before of [0, 2])
			await on(path, defineFacet(serveStore), async (host) => {
				const store = await storeOf(host);
				const { crew } = (await store.of({ captain: ids.workspace("w1") }, context))!;
				const kept = async () =>
					(await store.proofs.ofCrew.page({ crew }, 9, context)).items.map((row) => row.passed);
				assert.deepEqual(await kept(), before === 0 ? [] : [before]);
				await store.keepProof({ crew, line: line(20, 2) }, context);
				await store.keepProof({ crew, line: line(10, 1) }, context);
				assert.deepEqual(await kept(), [2], "read less far, it says nothing newer");
				if (before === 0) return;
				await store.dropProof({ session: ids.session("s77") }, context);
				assert.deepEqual(await kept(), []);
			});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.15.0 wrote with nothing lost and no board, until a person turns it on", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	try {
		const db = new DatabaseSync(path);
		db.exec(await readFile(new URL("./old/store-0.15.0.sql", import.meta.url), "utf8"));
		db.close();
		const captain = ids.workspace("w1");
		const helper = ids.session("s9");
		const post = (kind: "claim" | "note", at: number) => ({
			...{ session: helper, name: "Helper", kind, text: "Hello", to: [], at: epochOf(at) },
			files: [{ shown: "src", at: [{ key: "k", path: "src" }] }],
		});
		for (const cap of [0, 25])
			await on(path, defineFacet(serveStore), async (host) => {
				const store = await storeOf(host);
				const { crew, ...row } = (await store.of({ captain }, context))!;
				assert.deepEqual(
					[row.name, row.crewLimit, row.spent, row.decisions, row.restAfter, row.boardCap],
					["Web", 9, 1_250_000, "d4", 7_200_000, cap],
				);
				assert.deepEqual(
					(await store.waiting({ captain }, context)).map(({ run, text, from }) => [run, text.slice(0, 9), from]),
					[
						["goal:t1:1:2", "[A person", "goal"],
						["8", "Report 8", "crew"],
					],
				);
				assert.equal((await store.proofs.ofCrew.page({ crew }, 9, context)).items[0]?.passed, 2);
				const members = [helper];
				const wake = { wake: null, full: null };
				const say = (kind: "claim" | "note", at: number, call: string) =>
					store.post({ crew, members, post: post(kind, at), call, ...wake }, context);
				if (cap === 0) {
					assert.equal((await say("note", 100, "a")).refused, "off");
					await store.setBoard({ crew, cap: 25 }, context);
					assert.equal((await say("claim", 100, "a")).refused, "");
					assert.equal((await say("claim", 100, "a")).refused, "", "tried again");
					return;
				}
				assert.deepEqual(
					(await store.posts({ crew, limit: 9 }, context)).map(({ seq, files }) => [seq, files]),
					[[1, ["src"]]],
				);
				const claims = () => store.claims({ crew, members }, context);
				assert.equal((await claims()).length, 1);
				await store.setBoard({ crew, cap: 0 }, context);
				await store.setBoard({ crew, cap: 50 }, context);
				assert.deepEqual(await claims(), [], "on again, nobody holds what they held before");
				assert.equal((await store.of({ captain }, context))?.boardSince, 1, "and what was said is no news");
			});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
