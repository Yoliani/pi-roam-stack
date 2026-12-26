// Commands in the background on a real server: how they run and end, that they outlive Pi, who may do what, and that
// nothing is left behind.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { AgentShell, type CommandId, Running } from "../own.ts";
import { eventually, isAlive, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
before(async () => {
	pi = await testPi();
});
after(() => pi?.close());

const pidIn = (name: string) =>
	eventually(name, async () => Number(await readFile(join(pi.folder, name), "utf8").catch(() => "")) || undefined);

it("runs several side by side and answers each with its output and exit code", async () => {
	const session = await pi.makeSession("Several");
	const [first, second, third] = await pi.start(session, [
		"echo one; exit 3",
		"printf 'café 🎉'; pwd; echo oops >&2",
		"kill -TERM $$",
	]);
	assert.deepEqual([first, second, third], ["cmd_1", "cmd_2", "cmd_3"]);
	const one = await pi.wait(session, first!);
	assert.deepEqual([one.running, one.exitCode, one.output, one.why], [false, 3, "one", ""]);
	const two = await pi.wait(session, second!);
	assert.equal(two.output, `café 🎉${pi.folder}\noops`);
	assert.equal(two.exitCode, 0);
	assert.equal((await pi.wait(session, third!)).exitCode, 143);
	const { commands } = await pi.asAgent(session, (own, ctx) => own.list({}, ctx));
	assert.deepEqual(commands.map(({ id }) => id).sort(), ["cmd_1", "cmd_2", "cmd_3"]);
});

it("keeps accents whole however the output comes, and only the end of a lot of it", async () => {
	const session = await pi.makeSession("Bytes");
	const slow = `for b in '\\303' '\\251' '\\360\\237' '\\216\\211'; do printf "$b"; sleep 0.15; done; echo`;
	const lots = `yes "0123456789" | head -n 400000; echo end`;
	const [bytes, much] = await pi.start(session, [slow, lots]);
	assert.equal((await pi.wait(session, bytes!)).output, "é🎉");
	const end = await pi.wait(session, much!, 25_000);
	assert.equal(end.exitCode, 0);
	assert.equal(end.isCut, true);
	assert.ok(end.output.endsWith("0123456789\nend") && end.output.length <= 50_000);
	const kept = await pi.store((store, ctx) => store.printed({ session, id: much! }, ctx));
	assert.ok(kept.text.length <= 200_000 && kept.isCut);
});

it("sends text to a command, ends its input, and never shows what was sent as output", async () => {
	const session = await pi.makeSession("Input");
	const [id] = await pi.start(session, [`read -r name; echo "hi $name"; cat; echo over`]);
	const write = (text: string, end: boolean) =>
		pi.asAgent(session, (own, ctx) => own.write({ id: id!, text, end }, ctx));
	await new Promise((done) => setTimeout(done, 300));
	await write("Ana\n", false);
	await write("more", true);
	const done = await pi.wait(session, id!);
	assert.equal(done.output, "hi Ana\nmoreover");
	await assert.rejects(write("late", false), /cmd_1 has ended/);
});

it("stops a command with all it started, also one that won't end, and ends what one leaves behind", async () => {
	const session = await pi.makeSession("Stop");
	const [deaf, leaves] = await pi.start(session, [
		`trap '' INT TERM HUP; sh -c 'echo $$ > deaf; exec sleep 300' & wait; sleep 300`,
		"sleep 300 & echo $! > left; echo gone",
	]);
	const [child, left] = [await pidIn("deaf"), await pidIn("left")];
	assert.equal((await pi.wait(session, leaves!)).output, "gone");
	await eventually("what it left to end", async () => !isAlive(left));
	assert.ok(isAlive(child));
	const stopped = await pi.asAgent(session, (own, ctx) => own.stop({ id: deaf! }, ctx));
	assert.deepEqual([stopped.running, stopped.why], [false, "agent"]);
	await eventually("its child to end", async () => !isAlive(child));
});

it("starts one again under its name, and refuses more than may run", async () => {
	const session = await pi.makeSession("Again");
	const [id] = await pi.start(session, ["echo x >> times; wc -l < times; sleep 60"]);
	await eventually("its first line", async () => (await pi.read(session, id!)).output.trim() === "1");
	const again = await pi.asAgent(session, (own, ctx) => own.restart({ id: id! }, ctx));
	assert.deepEqual([again.id, again.running], [id, true]);
	await eventually("its second", async () => (await pi.read(session, id!)).output.trim() === "2");
	await pi.start(session, Array(7).fill("sleep 60"));
	await assert.rejects(pi.start(session, ["true"]), /at most 8 may run at once here, and 8 do/);
	for (let index = 1; index <= 8; index++) await pi.stopHard(session, `cmd_${index}` as CommandId);
	assert.equal(
		(await pi.asAgent(session, (own, ctx) => own.list({}, ctx))).commands.some((row) => row.running),
		false,
	);
});

it("outlives a reload of the plugin and a restart of Pi, with its output whole", async () => {
	const session = await pi.makeSession("Outlives");
	const [long, short] = await pi.start(session, [
		"for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24; do echo line $i; sleep 0.5; done; exit 7",
		"sleep 4; echo while off; exit 5",
	]);
	await eventually("its start", async () => (await pi.read(session, long!)).output.includes("line 2"));
	await pi.reload("engine.ts", "changed");
	await eventually("the engine again", async () => (await pi.read(session, long!).catch(() => undefined))?.running);
	await pi.whileOff(() => new Promise((done) => setTimeout(done, 4_000)));
	const off = await eventually("the one that ended meanwhile", async () => {
		const now = await pi.wait(session, short!, 5_000).catch(() => undefined);
		return now?.running === false && now;
	});
	assert.deepEqual([off.output, off.exitCode, off.why], ["while off", 5, ""]);
	const all = await pi.wait(session, long!, 25_000);
	assert.equal(all.exitCode, 7);
	assert.deepEqual(
		all.output.split("\n"),
		Array.from({ length: 24 }, (_, index) => `line ${index + 1}`),
	);
});

it("stops what runs once its session is archived or deleted, and says so", async () => {
	const [archived, deleted] = [await pi.makeSession("Archived"), await pi.makeSession("Deleted")];
	await pi.start(archived, ["echo $$ > archived; exec sleep 300"]);
	await pi.start(deleted, ["echo $$ > deleted; exec sleep 300"]);
	const pids = [await pidIn("archived"), await pidIn("deleted")];
	const among = (sessions: (typeof archived)[]) =>
		pi.asServer(async (ctx) => (await ctx.get(Running, {})).among({ sessions }, ctx));
	const quiet = await pi.makeSession("Quiet");
	assert.deepEqual(await among([archived, quiet, deleted]), [archived, deleted]);
	await pi.archive(archived);
	await pi.delete(deleted);
	for (const pid of pids) await eventually("its end", async () => !isAlive(pid));
	const row = await eventually("the end of it", async () => {
		const found = await pi.store((store, ctx) => store.get({ session: archived, id: "cmd_1" as CommandId }, ctx));
		return found?.running === false && found;
	});
	assert.equal(row.why, "archived");
	await eventually("nothing of the deleted one", async () =>
		pi.store(async (store, ctx) => (await store.ofSession({ session: deleted }, ctx)).length === 0),
	);
	assert.deepEqual(await among([archived, quiet, deleted]), []);
});

it("lets people do what their role on the machine lets them, and agents only with their right to work there", async () => {
	const session = await pi.makeSession("Rights");
	const [id] = await pi.start(session, ["echo seen; sleep 60"]);
	await eventually("its output", async () => (await pi.read(session, id!)).output === "seen");
	const vera = await pi.person("Vera", pi.place, "viewer");
	const eva = await pi.person("Eva", pi.place, "editor");
	const list = (who: typeof vera) => pi.asPerson(who, session, async (own, ctx) => (await own.list({}, ctx)).commands);
	assert.deepEqual(
		(await list(vera)).map(({ access }) => access),
		["read"],
	);
	assert.equal((await pi.asPerson(vera, session, (own, ctx) => own.output({ id: id! }, ctx))).text, "seen");
	await assert.rejects(
		pi.asPerson(vera, session, (own, ctx) => own.stop({ id: id! }, ctx)),
		/noUse/,
	);
	await assert.rejects(
		pi.asPerson(vera, session, (own, ctx) => own.restart({ id: id! }, ctx)),
		/noUse/,
	);
	assert.deepEqual(
		(await list(eva)).map(({ access }) => access),
		["use"],
	);
	await pi.asPerson(eva, session, (own, ctx) => own.stop({ id: id! }, ctx));
	assert.deepEqual(
		(await list(eva)).map(({ why, running }) => [why, running]),
		[["person", false]],
	);
	// Another session's agents and people hold neither object.
	const other = await pi.makeSession("Other");
	await assert.rejects(
		pi.as({ kind: "worker", session: other }, async (ctx) => (await ctx.get(AgentShell, { session })).list({}, ctx)),
	);
	await assert.rejects(pi.as(eva, async (ctx) => (await ctx.get(AgentShell, { session })).list({}, ctx)));
});

it("says why one can't start, and forgets the oldest of many that ended", async () => {
	const session = await pi.makeSession("Many");
	const at = { machine: pi.machine, folder: join(pi.folder, "nowhere") } as never;
	await assert.rejects(
		pi.asAgent(session, (own, ctx) =>
			own.start({ location: at, commands: ["true"], tells: false, conversation: "900001" as never }, ctx),
		),
		/folder .*nowhere can't be used/,
	);
	for (let turn = 0; turn < 4; turn++) {
		for (const id of await pi.start(session, Array(7).fill("true"))) await pi.wait(session, id);
		await eventually("their terminals closed", async () =>
			pi.store(async (store, ctx) => !(await store.held({}, ctx)).some((row) => row.session === session)),
		);
	}
	const [last] = await pi.start(session, ["true"]);
	await pi.wait(session, last!);
	assert.equal(last, "cmd_29");
	const { commands } = await pi.asAgent(session, (own, ctx) => own.list({}, ctx));
	assert.equal(commands.length, 21);
	assert.equal(commands[0]!.id, "cmd_29");
});
