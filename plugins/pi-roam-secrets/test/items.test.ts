// Logins and notes on a whole Pi: who gets what of them, a login allowed for agents, and that nothing encrypted of them
// is anywhere it could be read.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { person, refused } from "@earendil-works/pi-roam/v1/testing";
import { EVERYWHERE, OwnItems, type Scope } from "../own.ts";
import { type TestPi, testPi } from "./pi.ts";
import { tracesOf } from "./traces.ts";

const LOGIN = {
	website: "https://admin.shop-site-3kd8.example",
	username: "owner-9f2ka7@mail.example",
	password: "demo_password_7Qm2Zx9Lk4Rt",
	note: "recovery word lantern-orbit-5521",
};
const TEXT = "Door code of the storage room: velvet-harbor-8841\nand a second line";
const NOTHING = { website: "", username: "", password: "", note: "" };

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi?.close());

const items = <T>(act: (own: Reference<typeof OwnItems>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	pi.as(pi.owner, async (ctx) => act(await ctx.get(OwnItems, {}), ctx));
const listed = () => items(async (own, ctx) => (await until(own.items, () => true, ctx)).rows);
const addLogin = async (title: string, parts: Partial<typeof LOGIN> = {}) =>
	(await items((own, ctx) => own.add({ kind: "login", title, ...LOGIN, ...parts }, ctx))).key;
const addNote = async (title: string, note = TEXT) =>
	(await items((own, ctx) => own.add({ kind: "note", title, ...NOTHING, note }, ctx))).key;
const agentsOf = async (key: string) => (await listed()).find((row) => row.key === key)!.agents;
const share = async (key: string, name: string, scope: Scope = EVERYWHERE) => {
	const was = (await agentsOf(key))?.name ?? null;
	return items((own, ctx) => own.share({ key, was, name, scope }, ctx));
};
const read = async (key: string, part: keyof typeof LOGIN) =>
	(await items((own, ctx) => own.read({ key, part }, ctx))).value;
const change = async (key: string, parts: Partial<typeof LOGIN>, title = "Shop admin") => {
	const { savedAt: seen, agents } = (await listed()).find((row) => row.key === key)!;
	const form = await items((own, ctx) => own.form({ key }, ctx));
	return items((own, ctx) => own.change({ key, seen, agents, title, ...form, ...parts }, ctx));
};
const look = (session: SessionId, machine: MachineId = pi.device) =>
	pi.agents(session, async (agents, ctx) => (await agents.look({ machine }, ctx)).keys);
const run = (session: SessionId, command: string, keys: string[], machine: MachineId = pi.device) =>
	pi.agents(session, (agents, ctx) =>
		agents.run({ at: { machine, folder: pi.folder }, command, keys, timeout: 30 }, ctx),
	);

describe("the owner", () => {
	it("adds, reads, changes and deletes a login and a note; the list has their titles only", async () => {
		const [login, note] = [await addLogin("  Shop \n admin "), await addNote("Storage room")];
		const rows = await listed();
		const common = { agents: null, usedAt: 0 };
		assert.deepEqual(
			rows.map(({ savedAt: _at, ...row }) => row),
			[
				{ key: login, kind: "login", title: "Shop admin", ...common },
				{ key: note, kind: "note", title: "Storage room", ...common },
			],
		);
		for (const part of ["website", "username", "password", "note"] as const)
			assert.equal(await read(login, part), LOGIN[part]);
		assert.equal(await read(note, "note"), TEXT);
		assert.ok(!("password" in (await items((own, ctx) => own.form({ key: login }, ctx)))));
		await change(login, { username: "someone-else" });
		assert.deepEqual(
			[await read(login, "username"), await read(login, "password")],
			["someone-else", LOGIN.password],
		);
		await change(login, { password: " pin 12 " });
		assert.equal(await read(login, "password"), " pin 12 ", "kept as it was typed, also a short one");
		for (const key of [login, note]) await items((own, ctx) => own.remove({ key }, ctx));
		assert.deepEqual(await listed(), []);
		await assert.rejects(read(login, "password"), /no item/);
	});

	it("is refused what can't be kept, in words without it", async () => {
		const cases = [
			() => addLogin("Empty", NOTHING),
			() => addNote("Empty", " \n "),
			() => addLogin(" \n "),
			() => addLogin("Seen", { username: `demo\u200b${LOGIN.username}` }),
			() => addLogin("Lines", { website: `${LOGIN.website}\n${LOGIN.username}` }),
			() => addNote("Long", "é".repeat(40_000)),
			() => addLogin("Long", { password: LOGIN.password.repeat(100) }),
			() => addNote("Long", LOGIN.password.repeat(3000)),
		];
		for (const [at, attempt] of cases.entries())
			await assert.rejects(attempt(), (error: Error) => {
				const said = `${error.stack} ${JSON.stringify(error)}`;
				assert.ok(![LOGIN.username, LOGIN.password, "éééé"].some((value) => said.includes(value)), String(at));
				return true;
			});
		assert.deepEqual(await listed(), []);
	});

	it("can't undo a change made elsewhere meanwhile with an older form", async () => {
		const key = await addLogin("Shop admin");
		const { savedAt: seen } = (await listed())[0]!;
		await new Promise((later) => setTimeout(later, 5));
		await change(key, { password: "a-newer-password-1" });
		const old = { key, seen, agents: null, title: "Shop admin", website: "", username: "old", note: "" };
		await assert.rejects(
			items((own, ctx) => own.change(old, ctx)),
			/changed meanwhile/,
		);
		assert.deepEqual(
			[await read(key, "password"), await read(key, "username")],
			["a-newer-password-1", LOGIN.username],
		);
		const { savedAt } = (await listed())[0]!;
		const both = await Promise.allSettled(
			["first-password-1", "second-password-2"].map((password) =>
				items((own, ctx) => own.change({ ...old, seen: savedAt, password }, ctx)),
			),
		);
		assert.deepEqual(both.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
		const kept = ["first-password-1", "second-password-2"][both.findIndex(({ status }) => status === "fulfilled")];
		assert.equal(await read(key, "password"), kept);
	});
});

describe("nobody else", () => {
	it("reaches the owner's object: another person, an Admin, or an agent", async () => {
		await addLogin("Shop admin");
		const admin = await person(pi.server(), { name: "Ada", in: [pi.root], role: "admin" }, context);
		const session = await pi.makeSession();
		for (const who of [admin, { kind: "worker", session } as const])
			await refused(pi.as(who, (ctx) => ctx.get(OwnItems, {})));
	});

	it("learns that a private login or a note is there: no agent, and no plugin by any name", async () => {
		const session = await pi.makeSession();
		const none = await look(session);
		await addLogin("SHOP_ADMIN");
		await addNote("DEMO_KEY");
		assert.deepEqual(await look(session), none);
		for (const name of ["SHOP_ADMIN", "DEMO_KEY", "SHOP_ADMIN_PASSWORD"]) {
			await assert.rejects(run(session, "true", [name]), /there is no key .* for this session/);
			assert.equal(await pi.reads(name), null);
		}
	});

	it("a plugin gets nothing of a login that agents may use", async () => {
		await share(await addLogin("Shop admin"), "SHOP_ADMIN");
		for (const name of ["SHOP_ADMIN", "SHOP_ADMIN_PASSWORD"]) {
			assert.equal(await pi.reads(name), null);
			assert.equal(await pi.requests(name), "asked");
			assert.equal(await pi.reads(name), null);
		}
	});
});

describe("a login allowed for agents", () => {
	it("gives a command its variables, the password and the user name hidden, and never its note", async () => {
		const key = await addLogin("Shop admin");
		const session = await pi.makeSession();
		assert.deepEqual(await share(key, "SHOP_ADMIN"), { kind: "saved", key });
		const gives = ["SHOP_ADMIN_USERNAME", "SHOP_ADMIN_PASSWORD", "SHOP_ADMIN_URL"];
		assert.deepEqual(await look(session), [{ name: "SHOP_ADMIN", about: "Login: Shop admin", ready: true, gives }]);
		const ran = await run(
			session,
			`printf %s "$SHOP_ADMIN_PASSWORD" | wc -c; echo "$SHOP_ADMIN_USERNAME"; echo "$SHOP_ADMIN_PASSWORD"; printf %s "$SHOP_ADMIN_USERNAME:$SHOP_ADMIN_PASSWORD" | base64 | tr -d '\\n='; echo; echo "$SHOP_ADMIN_URL"; echo "[$SHOP_ADMIN]"; env | grep -c lantern`,
			["SHOP_ADMIN"],
		);
		const [size, user, password, basic, url, own, note] = ran.output.trim().split("\n");
		assert.equal(Number(size), LOGIN.password.length, "the command had it");
		assert.deepEqual(
			[user, password, url, own, note],
			["[hidden SHOP_ADMIN_USERNAME]", "[hidden SHOP_ADMIN_PASSWORD]", LOGIN.website, "[]", "0"],
		);
		const packed = Buffer.from(`${LOGIN.username}:${LOGIN.password}`).toString("base64").replaceAll("=", "");
		assert.match(basic!, /\[hidden SHOP_ADMIN_USERNAME\].*\[hidden SHOP_ADMIN_PASSWORD\]/);
		for (let at = 0; at + 12 <= packed.length; at++) assert.ok(!basic!.includes(packed.slice(at, at + 12)));
		assert.ok((await listed())[0]!.usedAt > 0);
	});

	it("shows a user name too short to hide, and gives no address where there is none", async () => {
		await share(await addLogin("Shop admin", { username: "admin", website: "" }), "SHOP_ADMIN");
		const ran = await run(await pi.makeSession(), 'echo "$SHOP_ADMIN_USERNAME [$SHOP_ADMIN_URL]"', ["SHOP_ADMIN"]);
		assert.equal(ran.output, "admin []\n");
	});

	it("only where the owner said: its projects, its machines, and not after it was taken back", async () => {
		const [shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
		const [inShop, inSite] = [await pi.makeSession(shop), await pi.makeSession(site)];
		const box = await pi.makeBox();
		const key = await addLogin("Shop admin");
		await share(key, "SHOP_ADMIN", { kind: "places", places: [shop] });
		assert.deepEqual(await look(inSite), []);
		await assert.rejects(run(inSite, "true", ["SHOP_ADMIN"]), /there is no key/);
		assert.equal((await run(inShop, "echo ok", ["SHOP_ADMIN"])).output, "ok\n");
		assert.deepEqual(
			(await look(inShop, box)).map(({ ready }) => ready),
			[false],
		);
		await assert.rejects(run(inShop, "true", ["SHOP_ADMIN"], box), /may not be used on the machine/);
		await items((own, ctx) => own.allowMachine({ key, machine: box, on: true }, ctx));
		assert.equal((await run(inShop, "echo ok", ["SHOP_ADMIN"], box)).output, "ok\n");
		await share(key, "SHOP_ADMIN");
		assert.deepEqual((await listed())[0]!.agents, { name: "SHOP_ADMIN", scope: EVERYWHERE, machines: [box] });
		await items((own, ctx) => own.allowMachine({ key, machine: box, on: false }, ctx));
		await assert.rejects(run(inShop, "true", ["SHOP_ADMIN"], box), /may not be used on the machine/);
		await items((own, ctx) => own.allowMachine({ key, machine: box, on: true }, ctx));
		await items((own, ctx) => own.unshare({ key }, ctx));
		assert.deepEqual((await listed())[0]!.agents, null);
		assert.deepEqual(await look(inShop), []);
		await assert.rejects(run(inShop, "true", ["SHOP_ADMIN"]), /there is no key/);
		await share(key, "SHOP_ADMIN");
		assert.deepEqual((await listed())[0]!.agents!.machines, [], "allowed anew, on no machine from before");
	});

	it("not by a page that is out of date: neither allowed again once it was made private, nor widened by a new name", async () => {
		const key = await addLogin("Shop admin");
		await share(key, "SHOP_ADMIN", { kind: "places", places: [await pi.makeProject("Shop")] });
		const late = (was: string | null, name: string, scope?: Scope) =>
			items((own, ctx) => own.share({ key, was, name, ...(scope === undefined ? {} : { scope }) }, ctx));
		const before = await agentsOf(key);
		await assert.rejects(late(null, "OTHER_ADMIN", EVERYWHERE), /changed meanwhile/);
		assert.deepEqual(await agentsOf(key), before);
		await late("SHOP_ADMIN", "OTHER_ADMIN");
		assert.deepEqual(await agentsOf(key), { ...before, name: "OTHER_ADMIN" }, "a new name leaves the rest");
		await items((own, ctx) => own.unshare({ key }, ctx));
		await assert.rejects(late("OTHER_ADMIN", "OTHER_ADMIN", EVERYWHERE), /changed meanwhile/);
		await assert.rejects(late(null, "OTHER_ADMIN"), /changed meanwhile/, "where has to be said");
		assert.equal(await agentsOf(key), null);
	});

	it("never with a password that can't be hidden, and says why; nor a note", async () => {
		const short = await addLogin("Alarm", { password: "4711" });
		const none = await addLogin("Alarm", { password: "" });
		const unseen = await addLogin("Alarm", { password: `demo\u200b${LOGIN.password}` });
		for (const key of [short, none, unseen]) await assert.rejects(share(key, "ALARM"), /can't be hidden/);
		await assert.rejects(share(await addNote("Storage room"), "ROOM"), /never for agents/);
		const key = await addLogin("Shop admin");
		await share(key, "SHOP_ADMIN");
		await assert.rejects(change(key, { password: "4711" }), /can't be hidden/);
		assert.equal(await read(key, "password"), LOGIN.password);
		assert.ok((await listed()).every(({ agents, title }) => (agents === null) === (title !== "Shop admin")));
	});

	it("has a name of its own among the keys and logins of a place", async () => {
		const session = await pi.makeSession();
		const [first, second] = [await addLogin("Shop admin"), await addLogin("Shop admin")];
		await pi.add("DEMO_KEY", "demo_value_1Ab8Cd3Ef6Gh");
		assert.equal((await share(first, "DEMO_KEY")).kind, "taken");
		await share(first, "SHOP_ADMIN");
		assert.deepEqual(await share(second, "SHOP_ADMIN"), { kind: "taken", key: first });
		assert.deepEqual(await pi.add("SHOP_ADMIN", "demo_value_1Ab8Cd3Ef6Gh"), { kind: "taken", key: first });
		for (const name of ["2-WRONG", "PATH", "LC_SHOP", "A".repeat(195)]) await assert.rejects(share(second, name));
		await pi.add("SHOP_ADMIN_PASSWORD", "demo_value_1Ab8Cd3Ef6Gh");
		await assert.rejects(run(session, "true", ["SHOP_ADMIN", "SHOP_ADMIN_PASSWORD"]), /in separate commands/);
	});
});

it("a command that waited for its machine gets nothing that was taken back meanwhile, a key or a login", async () => {
	const [box, shop] = [await pi.makeBox(), await pi.makeProject("Shop")];
	const session = await pi.makeSession();
	const allowed = async (name: string) => {
		const key = await addLogin(name);
		await share(key, name);
		await items((own, ctx) => own.allowMachine({ key, machine: box, on: true }, ctx));
		return key;
	};
	const logins = {
		machine: await allowed("L_MACHINE"),
		scope: await allowed("L_SCOPE"),
		name: await allowed("L_NAME"),
	};
	const addKey = async (name: string) => (await pi.add(name, "demo_value_1Ab8Cd3Ef6Gh", EVERYWHERE, box)).key;
	const keys = { machine: await addKey("K_MACHINE"), scope: await addKey("K_SCOPE"), stays: await addKey("K_STAYS") };
	const world = globalThis as { boxGate?: () => Promise<void> };
	let [reached, go] = [() => {}, () => {}];
	const waiting = new Promise<void>((done) => {
		reached = done;
	});
	const gate = new Promise<void>((done) => {
		go = done;
	});
	world.boxGate = () => {
		reached();
		return gate;
	};
	try {
		const names = ["L_MACHINE", "L_SCOPE", "L_NAME", "K_MACHINE", "K_SCOPE", "K_STAYS"];
		const ran = names.map((name) =>
			run(session, "echo ran", [name], box).then(
				({ output }) => output,
				(error: Error) => error.message,
			),
		);
		await waiting;
		// Every one of them is past its first check.
		await new Promise((later) => setTimeout(later, 500));
		const only: Scope = { kind: "places", places: [shop] };
		await items((own, ctx) => own.allowMachine({ key: logins.machine, machine: box, on: false }, ctx));
		await share(logins.scope, "L_SCOPE", only);
		await share(logins.name, "L_OTHER");
		await pi.own((own, ctx) => own.dropMachine({ key: keys.machine, machine: box }, ctx));
		await pi.own((own, ctx) => own.change({ key: keys.scope, scope: only }, ctx));
		go();
		const said = await Promise.all(ran);
		assert.match(said[0]!, /L_MACHINE may not be used on the machine/);
		assert.match(said[1]!, /no key L_SCOPE/);
		assert.match(said[2]!, /no key L_NAME/);
		assert.match(said[3]!, /K_MACHINE may not be used on the machine/);
		assert.match(said[4]!, /no key K_SCOPE/);
		assert.equal(said[5], "ran\n");
	} finally {
		go();
		delete world.boxGate;
	}
});

it("nothing encrypted of a login or a note is in any file or report, also after failures and a restart", async () => {
	const key = await addLogin("Shop admin");
	const [note, gone] = [await addNote("Storage room"), await addNote("Gone soon", "a-text-to-delete-77120")];
	await share(key, "SHOP_ADMIN");
	const session = await pi.makeSession();
	await run(session, 'echo "$SHOP_ADMIN_USERNAME $SHOP_ADMIN_PASSWORD"; exit 1', ["SHOP_ADMIN"]);
	await change(key, { password: "demo_changed_5Hn3Vb8Ws1" });
	await assert.rejects(change(key, { password: "tiny-99" }));
	await assert.rejects(addLogin("Seen", { username: `demo\u200b${LOGIN.username}` }));
	await items((own, ctx) => own.remove({ key: gone }, ctx));
	await pi.restart();
	assert.deepEqual(
		(await listed()).map(({ title }) => title),
		["Shop admin", "Storage room"],
	);
	assert.deepEqual([await read(key, "password"), await read(note, "note")], ["demo_changed_5Hn3Vb8Ws1", TEXT]);
	const { dataDir, errors } = pi.server();
	assert.notDeepEqual(await tracesOf("Storage room", dataDir), [], "the search finds what is in the clear");
	const all = [...Object.values(LOGIN), "demo_changed_5Hn3Vb8Ws1", "tiny-99", "a-text-to-delete-77120"];
	for (const value of [...all, "velvet-harbor-8841"]) {
		assert.deepEqual(await tracesOf(value, dataDir), []);
		assert.ok(!JSON.stringify(errors.map(String)).includes(value));
	}
});

it("the values of what was deleted or replaced leave the vault", async () => {
	const key = await addLogin("Shop admin");
	const note = await addNote("Storage room");
	const kept = await valuesKept();
	await items((own, ctx) => own.remove({ key: note }, ctx));
	assert.equal(await valuesKept(), kept - 1);
	await change(key, { note: "" });
	assert.equal(await valuesKept(), kept - 1);
	await pi.restart();
	assert.equal(await read(key, "password"), LOGIN.password, "the clean-up at a start knows them");
	assert.equal(await valuesKept(), kept - 1);
});

/** How many encrypted values Pi's vault holds, as its database has them. */
async function valuesKept(): Promise<number> {
	const { dataDir } = pi.server();
	let count = 0;
	for (const file of await readdir(dataDir, { recursive: true })) {
		if (!/\.(db|sqlite)$/.test(file)) continue;
		const database = new DatabaseSync(join(dataDir, file), { readOnly: true });
		const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
		for (const { name } of tables)
			if (/encrypted.values$/.test(String(name)))
				count += Number(database.prepare(`SELECT count(*) AS n FROM "${name}"`).get()!.n);
		database.close();
	}
	assert.ok(count > 0, "found the vault's table");
	return count;
}
