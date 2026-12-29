// Who may do what with the keys, where a key may be used, and that no value is left anywhere. A whole Pi: the vault, the
// places, the machines and this plugin work together here.
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { person, refused } from "@earendil-works/pi-roam/v1/testing";
import { SecretsToolsKind } from "../contract.ts";
import { AgentKeys, EVERYWHERE, OwnKeys, type Saved } from "../own.ts";
import { eventually, namesOf, type TestPi, testPi } from "./pi.ts";
import { tracesOf } from "./traces.ts";

const VALUE = "demo_value_7Qm2Zx9Lk4Rt";
const OTHER = "demo_other_1Ab8Cd3Ef6Gh";
const SHOW = "printf '%s' \"$DEMO_KEY\"";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi?.close());

const run = (session: SessionId, command: string, keys = ["DEMO_KEY"], machine: MachineId = pi.device, timeout = 30) =>
	pi.agents(session, (agents, ctx) => agents.run({ at: { machine, folder: pi.folder }, command, keys, timeout }, ctx));
const listed = () =>
	pi.own(async (own, ctx) =>
		(await until(own.keys, () => true, ctx)).rows.map(({ savedAt: _at, rev: _rev, ...row }) => row),
	);
const keyOf = (saved: Saved) => {
	assert.ok(saved.kind === "saved");
	return saved.key;
};
/** What the owner does to the key as it is now. */
const now = async <T>(
	key: string,
	act: (own: Reference<typeof OwnKeys>, rev: number, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) => pi.own(async (own, ctx) => act(own, (await own.look({ key }, ctx)).rev, ctx));

describe("the owner", () => {
	it("adds, reads, changes, replaces and deletes a key", async () => {
		const key = keyOf(await pi.add("DEMO_KEY", `  ${VALUE}\n`));
		const row = { key, name: "DEMO_KEY", about: "For DEMO_KEY", scope: EVERYWHERE, machines: [], usedAt: 0 };
		assert.deepEqual(await listed(), [row]);
		assert.equal((await pi.own((own, ctx) => own.read({ key }, ctx))).value, VALUE);
		await now(key, (own, rev, ctx) => own.change({ key, rev, about: "Reads payments" }, ctx));
		assert.deepEqual(await listed(), [{ ...row, about: "Reads payments" }]);
		await now(key, (own, rev, ctx) => own.replace({ key, rev, value: OTHER }, ctx));
		assert.equal((await pi.own((own, ctx) => own.read({ key }, ctx))).value, OTHER);
		await pi.own((own, ctx) => own.remove({ key }, ctx));
		assert.deepEqual(await listed(), []);
		await assert.rejects(
			pi.own((own, ctx) => own.read({ key }, ctx)),
			/no key/,
		);
	});

	it("keeps a key file whole, with the line break at its end that programs want", async () => {
		const file = "-----BEGIN DEMO-----\r\nabcdefghijklmnop\r\n-----END DEMO-----";
		const key = keyOf(await pi.add("DEMO_KEY", file));
		const { value } = await pi.own((own, ctx) => own.read({ key }, ctx));
		assert.equal(value, "-----BEGIN DEMO-----\nabcdefghijklmnop\n-----END DEMO-----\n");
	});

	it("is refused a name the system uses and a value that can't be kept, in words without the value", async () => {
		const cases: readonly (readonly [string, string])[] = [
			["PATH", VALUE],
			["LD_PRELOAD", VALUE],
			["DEMO_KEY", " q9-7k2x "],
			["DEMO_KEY", "a b c d e f"],
			// 8 characters as it is, 7 as most programs print it.
			["DEMO_KEY", "cafe\u0301123"],
			["DEMO_KEY", `demo\u200b${VALUE}`],
			["DEMO_KEY", `demo\u0007${VALUE}`],
			["DEMO_KEY", `${VALUE}\0${VALUE}`],
			["DEMO_KEY", VALUE.repeat(4000)],
			["DEMO_KEY", VALUE.repeat(20_000)],
		];
		for (const [name, value] of cases)
			await assert.rejects(pi.add(name, value), (error: Error) => {
				assert.ok(!`${error.stack} ${JSON.stringify(error)}`.includes(value.trim().slice(0, 20)), name);
				return true;
			});
		assert.deepEqual(await listed(), []);
	});

	it("never has two keys of one name used in one place", async () => {
		const [shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
		const first = keyOf(await pi.add("DEMO_KEY", VALUE, { kind: "places", places: [shop] }));
		const everywhere = keyOf(await pi.add("DEMO_KEY", OTHER));
		const taken = await pi.add("DEMO_KEY", OTHER, { kind: "places", places: [site, shop] });
		assert.deepEqual(taken, { kind: "taken", key: first });
		assert.deepEqual(await pi.add("DEMO_KEY", OTHER), { kind: "taken", key: everywhere });
		const change = await now(first, (own, rev, ctx) => own.change({ key: first, rev, scope: EVERYWHERE }, ctx));
		assert.deepEqual(change, { kind: "taken", key: everywhere });
		const both = await Promise.all([pi.add("RACE_KEY", VALUE), pi.add("RACE_KEY", OTHER)]);
		assert.deepEqual(both.map(({ kind }) => kind).toSorted(), ["saved", "taken"]);
	});
});

describe("nobody else", () => {
	it("reaches the owner's object: another person, even one who runs the Pi with them, or an agent", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const admin = await person(pi.server(), { name: "Ada", in: [pi.root], role: "admin" }, context);
		const session = await pi.makeSession();
		for (const who of [admin, { kind: "worker", session } as const])
			await refused(pi.as(who, (ctx) => ctx.get(OwnKeys, {})));
		for (const who of [admin, pi.owner]) await refused(pi.as(who, (ctx) => ctx.get(AgentKeys, {})));
	});

	it("gets a value from what the agents may call", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const session = await pi.makeSession();
		const looked = await pi.agents(session, (agents, ctx) => agents.look({ machine: pi.device }, ctx));
		assert.deepEqual(looked, {
			keys: [{ name: "DEMO_KEY", about: "For DEMO_KEY", ready: true }],
			owner: pi.owner.person,
			away: false,
		});
	});
});

describe("a command", () => {
	it("gets the keys it names and no others, and its output comes back with them hidden", async () => {
		await pi.add("DEMO_KEY", VALUE);
		await pi.add("OTHER_KEY", OTHER);
		const session = await pi.makeSession();
		const ran = await run(
			session,
			`${SHOW} | wc -c; ${SHOW}; echo; ${SHOW} | base64; echo "$DEMO_KEY" >&2; echo "[$OTHER_KEY]"; exit 3`,
		);
		assert.equal(ran.exitCode, 3);
		const lines = ran.output.replaceAll("=", "").trim().split("\n");
		assert.equal(Number(lines[0]), VALUE.length, "the command had it");
		assert.deepEqual(lines.slice(1), ["[hidden DEMO_KEY]", "[hidden DEMO_KEY]", "[hidden DEMO_KEY]", "[]"]);
		assert.ok((await listed()).find(({ name }) => name === "DEMO_KEY")!.usedAt > 0);
		assert.equal((await listed()).find(({ name }) => name === "OTHER_KEY")!.usedAt, 0);
	});

	it("works in its folder, says when it was stopped, and hides what it printed until then", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const session = await pi.makeSession();
		assert.equal((await run(session, "pwd -P")).output.trim(), pi.folder);
		const ran = await run(session, `${SHOW}; sleep 60`, ["DEMO_KEY"], pi.device, 1);
		assert.deepEqual(ran, {
			exitCode: null,
			output: "[hidden DEMO_KEY]",
			cut: false,
			problem: "the command was stopped after 1 seconds",
		});
	});

	it("that prints much keeps its end, and no piece of a value at the cut", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const session = await pi.makeSession();
		const line = `yes "$DEMO_KEY" | head -n 30000; echo end`;
		const ran = await run(session, line);
		assert.equal(ran.cut, true);
		assert.match(ran.output, /^[^\n]{0,17}\n?(\[hidden DEMO_KEY\]\n?)*end\n$/);
		for (let at = 0; at + 4 <= VALUE.length; at++) assert.ok(!ran.output.includes(VALUE.slice(at, at + 4)));
		const lines = await run(session, "seq 30000; echo end");
		assert.equal(lines.cut, true);
		assert.ok(lines.output.endsWith("30000\nend\n") && lines.output.length <= 50_000);
	});

	it("ends when the agent's run is stopped", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const session = await pi.makeSession();
		const stop = new AbortController();
		const command = "echo $$ > pid.txt; sleep 300";
		const ran = pi.agents(session, (agents, ctx) =>
			agents.run(
				{ at: { machine: pi.device, folder: pi.folder }, command, keys: ["DEMO_KEY"], timeout: 300 },
				withAbortSignal(stop.signal, ctx),
			),
		);
		const pid = Number(
			await eventually(
				() => readFile(join(pi.folder, "pid.txt"), "utf8").catch(() => ""),
				(text) => text.endsWith("\n"),
			),
		);
		stop.abort();
		await assert.rejects(ran);
		await eventually(
			async () => {
				try {
					return process.kill(pid, 0);
				} catch {
					return false;
				}
			},
			(alive) => !alive,
		);
	});

	it("never has the value on its command line", async () => {
		await pi.add("DEMO_KEY", VALUE);
		const session = await pi.makeSession();
		const ran = await run(session, "ps -axww -o command= > seen.txt; echo done");
		assert.equal(ran.output, "done\n");
		const seen = await readFile(join(pi.folder, "seen.txt"), "utf8");
		assert.ok(seen.includes("seen.txt"), "the list has the command itself");
		assert.ok(!seen.includes(VALUE));
	});
});

describe("where a key may be used", () => {
	it("a project's key: in its sessions and those of projects in it, nowhere else", async () => {
		const shop = await pi.makeProject("Shop");
		const inside = await pi.makeProject("Checkout", shop);
		const site = await pi.makeProject("Site");
		await pi.add("DEMO_KEY", VALUE, { kind: "places", places: [shop] });
		for (const place of [shop, inside]) {
			const ran = await run(await pi.makeSession(place), SHOW);
			assert.equal(ran.output, "[hidden DEMO_KEY]");
		}
		for (const place of [site, pi.root]) {
			const session = await pi.makeSession(place);
			const { keys } = await pi.agents(session, (agents, ctx) => agents.look({ machine: pi.device }, ctx));
			assert.deepEqual(keys, []);
			await assert.rejects(run(session, SHOW), /there is no key DEMO_KEY for this session/);
		}
	});

	it("of two keys with one name, the nearer place's", async () => {
		const shop = await pi.makeProject("Shop");
		await pi.add("DEMO_KEY", VALUE);
		await pi.add("DEMO_KEY", "a-longer-demo-value-for-the-shop", { kind: "places", places: [shop] });
		const size = async (session: SessionId) => Number((await run(session, `${SHOW} | wc -c`)).output);
		assert.equal(await size(await pi.makeSession(shop)), "a-longer-demo-value-for-the-shop".length);
		assert.equal(await size(await pi.makeSession()), VALUE.length);
	});

	it("another machine: only a key the owner allowed there, and then without a file or a command line", async () => {
		const box = await pi.makeBox();
		const session = await pi.makeSession();
		const key = keyOf(await pi.add("DEMO_KEY", VALUE));
		const look = () => pi.agents(session, (agents, ctx) => agents.look({ machine: box }, ctx));
		assert.deepEqual(
			(await look()).keys.map(({ ready }) => ready),
			[false],
		);
		await assert.rejects(run(session, SHOW, ["DEMO_KEY"], box), /may not be used on the machine you work on/);
		await now(key, (own, rev, ctx) => own.extend({ key, rev, machine: box }, ctx));
		const ran = await run(session, `${SHOW}; ps -axww -o command= > seen.txt`, ["DEMO_KEY"], box);
		assert.deepEqual(ran, { exitCode: 0, output: "[hidden DEMO_KEY]", cut: false });
		assert.deepEqual(await tracesOf(VALUE, pi.folder), []);
		const second = await pi.makeBox();
		await assert.rejects(run(session, SHOW, ["DEMO_KEY"], second), /may not be used/, "that one machine, no other");
		await pi.own((own, ctx) => own.dropMachine({ key, machine: box }, ctx));
		await assert.rejects(run(session, SHOW, ["DEMO_KEY"], box), /may not be used/);
	});

	it("a machine the session's agents may not work on: none", async () => {
		await pi.add("DEMO_KEY", VALUE, EVERYWHERE, "no-such-machine" as MachineId);
		const session = await pi.makeSession();
		await assert.rejects(run(session, SHOW, ["DEMO_KEY"], "no-such-machine" as MachineId), /not available/);
	});

	it("what a request finds: the key in use here, else those of that name kept elsewhere", async () => {
		const [north, south] = [await pi.makeProject("North"), await pi.makeProject("South")];
		const [shop, other] = [await pi.makeProject("Shop", north), await pi.makeProject("Shop", south)];
		const first = keyOf(await pi.add("DEMO_KEY", VALUE, { kind: "places", places: [shop] }));
		const second = keyOf(await pi.add("DEMO_KEY", OTHER, { kind: "places", places: [other, north] }));
		const standing = async (session: SessionId) => {
			const found = await pi.own((own, ctx) => own.standing({ name: "DEMO_KEY", session }, ctx));
			return [found.place, found.here?.key, found.others.map((row) => row.key)];
		};
		assert.deepEqual(await standing(await pi.makeSession(shop)), [shop, first, []]);
		assert.deepEqual(await standing(await pi.makeSession(south)), [south, undefined, [first, second]]);
		assert.deepEqual(await standing(await pi.makeSession()), [null, undefined, [first, second]]);
	});

	it("extending a key allows that place alone, and is refused where another of its name is", async () => {
		const [shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
		const key = keyOf(await pi.add("DEMO_KEY", VALUE, { kind: "places", places: [shop] }));
		await now(key, (own, rev, ctx) => own.extend({ key, rev, place: site }, ctx));
		assert.deepEqual((await listed())[0]!.scope, { kind: "places", places: [shop, site] });
		const everywhere = keyOf(await pi.add("DEMO_KEY", OTHER));
		const refusal = await now(key, (own, rev, ctx) => own.extend({ key, rev, place: null }, ctx));
		assert.deepEqual(refusal, { kind: "taken", key: everywhere });
	});
});

it("a value that a crash left without its key is removed at the next start", async () => {
	const key = keyOf(await pi.add("DEMO_KEY", VALUE));
	const inVault = <T>(
		act: (vault: Reference<typeof Secrets>, thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	) =>
		pi.server().host.root(async (ctx) => {
			const { thing } = await ctx.get(OneThing, { kind: SecretsToolsKind.name });
			return act(await ctx.get(Secrets, {}), await until(thing, (id) => id !== "", ctx), ctx);
		}, context);
	const token = await inVault((vault, thing, ctx) => vault.put({ thing, value: Buffer.from(OTHER) }, ctx));
	const left = () =>
		inVault((vault, thing, ctx) =>
			vault.get({ thing, token }, ctx).then(
				() => true,
				() => false,
			),
		);
	assert.equal(await left(), true);
	await pi.restart();
	await eventually(left, (there) => !there);
	assert.equal((await pi.own((own, ctx) => own.read({ key }, ctx))).value, VALUE);
});

it("a restart keeps the keys, and no value is in any file or report, also after failures", async () => {
	const key = keyOf(await pi.add("DEMO_KEY", VALUE));
	const gone = keyOf(await pi.add("GONE_KEY", OTHER));
	const session = await pi.makeSession();
	await run(session, `echo "$DEMO_KEY"; exit 1`);
	await assert.rejects(run(session, SHOW, ["MISSING_KEY"]));
	await assert.rejects(pi.add("PATH", VALUE));
	const { ok, problem } = await pi
		.agents(session, (agents, ctx) =>
			agents.run(
				{ at: { machine: pi.device, folder: "/no/such/folder" }, command: SHOW, keys: ["DEMO_KEY"], timeout: 5 },
				ctx,
			),
		)
		.then(
			({ problem }) => ({ ok: true, problem }),
			(error: Error) => ({ ok: false, problem: error.message }),
		);
	assert.ok(ok && problem !== undefined && !problem.includes(VALUE), problem);
	await pi.own((own, ctx) => own.remove({ key: gone }, ctx));
	await pi.restart();
	assert.deepEqual(namesOf(await listed()), ["DEMO_KEY"]);
	assert.equal((await pi.own((own, ctx) => own.read({ key }, ctx))).value, VALUE);
	const { dataDir, errors } = pi.server();
	assert.ok((await stat(dataDir)).isDirectory());
	assert.notDeepEqual(await tracesOf("DEMO_KEY", dataDir), [], "the search finds what is there");
	for (const value of [VALUE, OTHER]) {
		assert.deepEqual(await tracesOf(value, dataDir), []);
		assert.ok(!JSON.stringify(errors.map(String)).includes(value));
	}
});
