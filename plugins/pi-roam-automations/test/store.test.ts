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
import {
	AutomationStore,
	AutomationsV1,
	AutomationsV2,
	AutomationsV3,
	RunsV1,
	RunsV2,
	RunsV3,
	serveStore,
} from "../store.ts";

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

/** What an automation and a run from before 0.4.0 have of commands: nothing. */
const NO_COMMAND = { print: "", misses: 0 };
const NO_CHECK = { checkedAt: 0, output: "", isCut: false, checks: 0 };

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
					...NO_COMMAND,
				});
				assert.deepEqual(await store.runsOf({ automation: "a" as never }, context), [
					{ ...run, tidy: "", left: "", home: "", ...NO_CHECK },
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
					assert.deepEqual(await store.get({ automation: each.automation as never }, context), {
						...each,
						...NO_COMMAND,
					});
				assert.deepEqual(await store.runsOf({ automation: "a0" as never }, context), [{ ...ran, ...NO_CHECK }]);
				assert.deepEqual(await store.listening({}, context), []);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("opens the store 0.3.0 wrote: those on GitHub too, none with a command, and one can be set then", async () => {
	const folder = await mkdtemp(join(tmpdir(), "automations-store-"));
	const path = join(folder, "store.db");
	const github = { kind: "github", host: "github.com", owner: "acme", repo: "shop", event: "checks", branch: "" };
	const rest = { archive: true, maker: "" };
	const before = [
		{ ...automation, automation: "a0", ...rest },
		{ ...automation, automation: "a1", when: github, nextAt: 0, paused: "often", failures: 2, ...rest },
	];
	const happened = {
		id: "1",
		event: "checks",
		at: 2,
		ready: true,
		watched: false,
		name: "CI",
		number: 0,
		title: "",
		branch: "main",
		by: "",
		url: "https://github.com/acme/shop/commit/a1",
	};
	const ran = { ...run, automation: "a1", cause: "github", tidy: "", left: "", home: "", events: [happened] };
	const open = { ...ran, run: "r2", automation: "a0", open: true, state: "working", endedAt: 0, at: 3, events: [] };
	try {
		const old = defineFacet((host) => {
			host.serve(OldStore, (_params, self) => {
				const [automations, runs] = [self.table(AutomationsV3), self.table(RunsV3)];
				return {
					fill: (_args, ctx) =>
						self.tx(async (tx) => {
							for (const each of before) tx.put(automations, each as never);
							for (const each of [ran, open]) tx.put(runs, each as never);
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
					assert.deepEqual(await store.get({ automation: each.automation as never }, context), {
						...each,
						...NO_COMMAND,
					});
				assert.deepEqual(await store.runsOf({ automation: "a1" as never }, context), [{ ...ran, ...NO_CHECK }]);
				assert.deepEqual(await store.open({}, context), [{ ...open, ...NO_CHECK }]);
				const command = {
					line: "true",
					location: { machine: "m", folder: "/work" },
					wakes: "fails",
					text: "",
					seconds: 60,
				} as never;
				const change = { automation: "a0" as never, by: "person", now: 9 as never } as const;
				assert.deepEqual((await store.change({ ...change, command }, context)).command, command);
				const { command: none } = await store.change({ ...change, command: null }, context);
				assert.equal(none, undefined);
				assert.ok(!("command" in (await store.get({ automation: "a0" as never }, context))!));
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
