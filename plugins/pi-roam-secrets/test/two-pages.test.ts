// Two pages of the owner's at once. Everything a page reads carries a count of the changes (`Rev`), and everything it
// changes or gives sends it back. So of every pair of the owner's calls: once one page did something, what the other
// wanted to do to what it had seen does nothing, and what only takes back or deletes is done all the same.
import assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { type Ctx, type PiRoamPrincipal, type Reference, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { OwnItems, type OwnKeys, type Saved, type Scope } from "../own.ts";
import { type TestPi, testPi } from "./pi.ts";

const VALUE = "demo_value_7Qm2Zx9Lk4Rt";
const [BOX, SPARE] = ["box-machine", "spare-machine"] as [MachineId, MachineId];
const READER = "acme.reader";

let pi: TestPi;
let shop: WorkspaceId;
let site: WorkspaceId;
// Not in a `before`: Node runs that even when a name given on the command line leaves out every test here, never comes
// to the `after`, and the server keeps the process open.
beforeEach(async () => {
	if (pi !== undefined) return;
	pi = await testPi();
	[shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
});
after(() => pi?.close());

type Keys = Reference<typeof OwnKeys>;
type Items = Reference<typeof OwnItems>;
type Of = Ctx<PiRoamPrincipal>;
/** One of the owner's calls: `rev` is what its page showed. */
type Act<O> = (own: O, key: string, rev: number, ctx: Of) => Promise<Saved | null>;
const only = (...places: WorkspaceId[]): Scope => ({ kind: "places", places });

/** Those that change or give something. */
const KEY_GUARDED: Record<string, Act<Keys>> = {
	replace: (own, key, rev, ctx) => own.replace({ key, rev, value: "demo_other_1Ab8Cd3Ef6Gh" }, ctx),
	"replace, with a machine": (own, key, rev, ctx) =>
		own.replace({ key, rev, value: "demo_other_1Ab8Cd3Ef6Gh", machine: BOX }, ctx),
	"change what it is for": (own, key, rev, ctx) => own.change({ key, rev, about: "Something else" }, ctx),
	"change its projects": (own, key, rev, ctx) => own.change({ key, rev, scope: only(site) }, ctx),
	"change it to everywhere": (own, key, rev, ctx) => own.change({ key, rev, scope: { kind: "everywhere" } }, ctx),
	"allow one project more": (own, key, rev, ctx) => own.extend({ key, rev, place: site }, ctx),
	"allow a machine": (own, key, rev, ctx) => own.extend({ key, rev, machine: BOX }, ctx),
	"allow a plugin": (own, key, rev, ctx) => own.extend({ key, rev, plugin: "acme.new" }, ctx),
};
/** Those that only take back. */
const KEY_FREE: Record<string, Act<Keys>> = {
	"take back a machine": (own, key, _rev, ctx) => own.dropMachine({ key, machine: SPARE }, ctx),
	"take back a plugin": (own, key, _rev, ctx) => own.disallow({ key, plugin: READER }, ctx),
};
const TEXTS = { title: "Shop admin", website: "", username: "ada", note: "" };
const ITEM_GUARDED: Record<string, Act<Items>> = {
	"change its text": (own, key, rev, ctx) => own.change({ key, rev, ...TEXTS, note: "Another note" }, ctx),
	"change its password": (own, key, rev, ctx) => own.change({ key, rev, ...TEXTS, password: "demo_other_1Ab8" }, ctx),
	"change its title": (own, key, rev, ctx) => own.change({ key, rev, ...TEXTS, title: "Another" }, ctx),
	"rename it for agents": (own, key, rev, ctx) => own.share({ key, rev, name: "OTHER_NAME" }, ctx),
	"change its projects": (own, key, rev, ctx) => own.share({ key, rev, name: "SHOP_ADMIN", scope: only(site) }, ctx),
	"allow a machine": (own, key, rev, ctx) => own.allowMachine({ key, rev, machine: BOX }, ctx),
};
const ITEM_FREE: Record<string, Act<Items>> = {
	"take back a machine": (own, key, _rev, ctx) => own.dropMachine({ key, machine: SPARE }, ctx),
	"make it private": (own, key, _rev, ctx) => own.unshare({ key }, ctx),
};

/** A key for one project, on one machine, read by one plugin; and all there is of it. */
const KEY_WORLD = {
	make: () =>
		pi.own(async (own, ctx) => {
			const made = { name: "DEMO_KEY", value: VALUE, about: "Payments", scope: only(shop) };
			const saved = await own.add({ ...made, machine: SPARE, plugin: READER }, ctx);
			assert.ok(saved.kind === "saved");
			return saved.key;
		}),
	act: <T>(act: (own: Keys, ctx: Of) => Promise<T>) => pi.own(act),
	state: (own: Keys, key: string, ctx: Of) =>
		Promise.all([own.look({ key }, ctx), own.read({ key }, ctx)]).then(([row, { value }]) => ({ row, value })),
};
const ITEM_WORLD = {
	make: () =>
		ITEM_WORLD.act(async (own, ctx) => {
			const { key } = await own.add({ kind: "login", ...TEXTS, password: VALUE }, ctx);
			await own.share({ key, rev: 0, name: "SHOP_ADMIN", scope: only(shop) }, ctx);
			await own.allowMachine({ key, rev: 1, machine: SPARE }, ctx);
			return key;
		}),
	act: <T>(act: (own: Items, ctx: Of) => Promise<T>): Promise<T> =>
		pi.as(pi.owner, async (ctx) => act(await ctx.get(OwnItems, {}), ctx)),
	state: async (own: Items, key: string, ctx: Of) => {
		const row = (await until(own.items, () => true, ctx)).rows.find((each) => each.key === key)!;
		return { row, value: (await own.read({ key, part: "password" }, ctx)).value, form: await own.form({ key }, ctx) };
	},
};

type World<O> = {
	readonly make: () => Promise<string>;
	readonly act: <T>(act: (own: O, ctx: Of) => Promise<T>) => Promise<T>;
	readonly state: (own: O, key: string, ctx: Of) => Promise<{ readonly row: { readonly rev: number } }>;
};

function pairs<O extends { remove(args: { key: string }, ctx: Of): Promise<null> }>(
	world: World<O>,
	guarded: Record<string, Act<O>>,
	free: Record<string, Act<O>>,
) {
	const state = (key: string) => world.act((own, ctx) => world.state(own, key, ctx));
	const does = (act: Act<O>, key: string, rev: number) => world.act((own, ctx) => act(own, key, rev, ctx));
	const drop = (key: string) => world.act((own, ctx) => own.remove({ key }, ctx));

	it("one after the other: what changes or gives does nothing to what it hadn't seen", async () => {
		for (const [first, one] of Object.entries({ ...guarded, ...free }))
			for (const [second, two] of Object.entries(guarded)) {
				const key = await world.make();
				const seen = (await state(key)).row.rev;
				const done = await does(one, key, seen);
				assert.ok(done === null || done.kind === "saved", first);
				const between = await state(key);
				assert.ok(between.row.rev > seen, `${first} counts`);
				assert.deepEqual(await does(two, key, seen), { kind: "changed" }, `${first}, then ${second}`);
				assert.deepEqual(await state(key), between, `${first}, then ${second}: nothing else happened`);
				await drop(key);
			}
	});

	it("at the same time: one of two is done, whole", async () => {
		for (const [first, one] of Object.entries(guarded))
			for (const [second, two] of Object.entries(guarded)) {
				const key = await world.make();
				const { rev } = (await state(key)).row;
				const done = await Promise.all([does(one, key, rev), does(two, key, rev)]);
				assert.deepEqual(done.map((each) => each?.kind).toSorted(), ["changed", "saved"], `${first} and ${second}`);
				assert.equal((await state(key)).row.rev, rev + 1);
				await drop(key);
			}
	});

	it("what takes back is done whatever changed since, before it or beside it", async () => {
		for (const [first, one] of Object.entries({ ...guarded, ...free }))
			for (const [second, two] of Object.entries(free))
				for (const together of [false, true]) {
					const key = await world.make();
					const { rev } = (await state(key)).row;
					if (together) await Promise.all([does(one, key, rev), does(two, key, rev)]);
					else {
						await does(one, key, rev);
						await does(two, key, rev);
					}
					const left = JSON.stringify(await state(key));
					const taken = second === "take back a plugin" ? "Forecast" : SPARE;
					assert.ok(!left.includes(taken), `${first}, then ${second}`);
					if (second === "make it private") assert.ok(left.includes('"agents":null'), first);
					await drop(key);
				}
	});

	it("deleted elsewhere: everything else is refused, and brings nothing back", async () => {
		for (const [name, act] of Object.entries({ ...guarded, ...free })) {
			const key = await world.make();
			const { rev } = (await state(key)).row;
			await drop(key);
			await assert.rejects(does(act, key, rev), /no key|no item/, name);
			await assert.rejects(state(key));
			await drop(key);
		}
	});
}

describe("two pages of a key", () => pairs(KEY_WORLD, KEY_GUARDED, KEY_FREE));
describe("two pages of a login", () => pairs(ITEM_WORLD, ITEM_GUARDED, ITEM_FREE));

it("two pages add at the same time: of two of one name in one place one is there, with its own machine and plugin", async () => {
	const add = (machine: MachineId, plugin: string) =>
		pi.own((own, ctx) =>
			own.add({ name: "RACE_KEY", value: VALUE, about: "", scope: only(shop), machine, plugin }, ctx),
		);
	const done = await Promise.all([add(BOX, "acme.one"), add(SPARE, "acme.two")]);
	assert.deepEqual(done.map(({ kind }) => kind).toSorted(), ["saved", "taken"]);
	const won = done.findIndex(({ kind }) => kind === "saved");
	const saved = done[won]!;
	assert.ok(saved.kind === "saved");
	const row = await pi.own((own, ctx) => own.look({ key: saved.key }, ctx));
	assert.deepEqual([row.machines, row.readers], [[[BOX, SPARE][won]], [["acme.one", "acme.two"][won]]]);
});

it("uses don't count: a page stays right while agents and plugins use what it shows", async () => {
	const saved = await pi.add("USED_KEY", VALUE);
	assert.ok(saved.kind === "saved");
	const { key } = saved;
	await pi.own((own, ctx) => own.extend({ key, rev: 0, plugin: READER }, ctx));
	const session = await pi.makeSession();
	const at = { machine: pi.device, folder: pi.folder };
	await pi.agents(session, (own, ctx) => own.run({ at, command: "true", keys: ["USED_KEY"], timeout: 20 }, ctx));
	assert.equal(await pi.reads("USED_KEY"), VALUE);
	const row = await pi.own((own, ctx) => own.look({ key }, ctx));
	assert.ok(row.usedAt > 0);
	assert.equal(row.rev, 1);
});

it("a form's text and its count are of one moment, however the two are asked for", async () => {
	const key = await ITEM_WORLD.make();
	const write = async () => {
		for (let at = 1; at <= 30; at++) {
			const { rev } = await ITEM_WORLD.act((own, ctx) => own.form({ key }, ctx));
			await ITEM_WORLD.act((own, ctx) => own.change({ key, rev, ...TEXTS, note: `note ${rev + 1}` }, ctx));
		}
	};
	const writing = write();
	let ended = false;
	void writing.finally(() => {
		ended = true;
	});
	while (!ended) {
		const { rev, note } = await ITEM_WORLD.act((own, ctx) => own.form({ key }, ctx));
		assert.ok(note === "" || note === `note ${rev}`, `${note} at ${rev}`);
	}
	await writing;
});
