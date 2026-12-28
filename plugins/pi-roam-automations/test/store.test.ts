// The store 0.1.0 wrote, opened by this version: every automation and run is there, archiving is on, and nothing is to be
// done about sessions from before.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
import { automationsPlugin } from "../plugin.ts";
import { AutomationStore, AutomationsV1, AutomationsV2, RunsV1, RunsV2, serveStore } from "../store.ts";

async function on(path: string, facet: Facet<PiRoamPrincipal>, act: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "automations", facet }], context);
		await act(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

const OldStore = automationsPlugin.local("store", { version: 1, params: {}, members: { fill: method(obj({})) } });
const automation = {
	automation: "a",
	person: "p",
	session: "",
	name: "News",
	task: "Look",
	when: { kind: "every", minutes: 60 },
	target: { kind: "new", place: "w", location: null, model: null },
	nextAt: 5,
	paused: "",
	failures: 0,
	request: "",
	madeAt: 1,
};
const run = {
	run: "r",
	automation: "a",
	open: false,
	state: "done",
	why: "",
	detail: "",
	cause: "time",
	dueAt: 2,
	at: 2,
	sentAt: 2,
	endedAt: 3,
	name: "News",
	task: "Look",
	target: automation.target,
	session: "s",
	conversation: "1",
	answer: "All sent.",
	model: "m",
	skipped: 0,
	person: "p",
	newAt: 2,
};

it("opens the store 0.1.0 wrote", async () => {
	const folder = await mkdtemp(join(tmpdir(), "automations-store-"));
	const path = join(folder, "store.db");
	try {
		const old = defineFacet((host) => {
			host.serve(OldStore, (_params, self) => {
				const [automations, runs] = [self.table(AutomationsV1), self.table(RunsV1)];
				return {
					fill: (_args, ctx) =>
						self.tx(async (tx) => {
							tx.put(automations, automation as never);
							tx.put(runs, run as never);
							return null;
						}, ctx),
				};
			});
		});
		await on(path, old, async (host) => void (await (await host.get(OldStore, {}, context)).fill({}, context)));
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(AutomationStore, {}, context);
				assert.deepEqual(await store.get({ automation: "a" as never }, context), {
					...automation,
					archive: true,
					maker: "",
				});
				assert.deepEqual(await store.runsOf({ automation: "a" as never }, context), [
					{ ...run, tidy: "", left: "", home: "" },
				]);
				assert.deepEqual(await store.untidy({}, context), []);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.2.1 wrote, whatever its automations ran by, and has nothing of GitHub in it", async () => {
	const folder = await mkdtemp(join(tmpdir(), "automations-store-"));
	const path = join(folder, "store.db");
	const zone = "Europe/Madrid";
	const whens = [
		automation.when,
		{ kind: "once", day: "2027-01-05", time: "09:00", zone },
		{ kind: "clock", time: "09:00", days: ["mon"], zone },
	];
	const before = whens.map((when, at) => ({ ...automation, automation: `a${at}`, when, archive: false, maker: "" }));
	const ran = { ...run, automation: "a0", tidy: "left", left: "asks", home: "w" };
	try {
		const old = defineFacet((host) => {
			host.serve(OldStore, (_params, self) => {
				const [automations, runs] = [self.table(AutomationsV2), self.table(RunsV2)];
				return {
					fill: (_args, ctx) =>
						self.tx(async (tx) => {
							for (const each of before) tx.put(automations, each as never);
							tx.put(runs, ran as never);
							return null;
						}, ctx),
				};
			});
		});
		await on(path, old, async (host) => void (await (await host.get(OldStore, {}, context)).fill({}, context)));
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(AutomationStore, {}, context);
				for (const each of before)
					assert.deepEqual(await store.get({ automation: each.automation as never }, context), each);
				assert.deepEqual(await store.runsOf({ automation: "a0" as never }, context), [ran]);
				assert.deepEqual(await store.listening({}, context), []);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
