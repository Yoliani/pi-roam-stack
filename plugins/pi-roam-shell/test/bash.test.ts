// Pi's `bash` with this plugin around it, next to Pi's `bash` without it, on real servers with real commands; and what
// becomes of a call that is moved.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { epochOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { CommandId } from "../own.ts";
import { eventually, isAlive, MAIN, script, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let plain: TestPi;
before(async () => {
	pi = await testPi();
	plain = await testPi({ isPlain: true });
});
after(async () => {
	await pi?.close();
	await plain?.close();
});

const bash = (command: string, timeout?: number) =>
	callAnswer("bash", timeout === undefined ? { command } : { command, timeout });
const says = (at: TestPi, session: SessionId, words: string, seconds = 30) =>
	eventually(words, async () => (await at.transcript(session)).includes(words), seconds);
const go = async (at: TestPi, name: string, answers: string[]) => {
	const session = await at.makeSession(name, { model: await at.model(name, answers) });
	await at.say(session, "Go");
	return session;
};
const pidIn = (at: TestPi, name: string) =>
	eventually(name, async () => Number(await readFile(join(at.folder, name), "utf8").catch(() => "")) || undefined);
const rowOf = (session: SessionId, id: string) =>
	pi.store((store, ctx) => store.get({ session, id: id as CommandId }, ctx));

const CASES: Record<string, string> = {
	"both streams and an exit code": bash("echo out; echo err >&2; exit 3"),
	"no output": bash("true"),
	"accents that come in pieces": bash("printf '\\303'; sleep 0.2; printf '\\251\\n'"),
	"a lot of output": bash('for i in $(seq 1 60000); do echo "line $i of many"; done; exit 1'),
	"one very long line": bash("head -c 300000 /dev/zero | tr '\\0' x"),
	"a time limit": bash("echo begun; sleep 30; echo never", 1),
	"a time limit that makes no sense": bash("echo never", -1),
	"a child left behind": bash("sleep 1.5 & echo parent"),
	"a child left behind that keeps printing": bash("(sleep 0.3; echo child) & echo parent"),
	"a signal": bash("kill -9 $$"),
	"arguments that are wrong": callAnswer("bash", { timeout: 3 }),
	"longer than a person needs to see it": bash("echo a; sleep 2.6; echo b; exit 4"),
	"a script's own call": script(
		`const { output, exitCode, truncated } = await tools.bash({ command: "echo in; exit 5" }).catch((error) => ({ output: String(error) }));
		return JSON.stringify([output, exitCode, truncated]);`,
	),
};

it("gives exactly what Pi's bash gives, case by case", async () => {
	for (const [name, answer] of Object.entries(CASES)) {
		const took: number[] = [];
		const results: unknown[] = [];
		for (const at of [pi, plain]) {
			const session = await go(at, name, [answer, "Over."]);
			const from = Date.now();
			await says(at, session, "Over.");
			took.push(Date.now() - from);
			const [only, ...more] = await at.results(session);
			assert.deepEqual(more, []);
			results.push(only);
		}
		assert.ok(results[1] !== undefined, name);
		assert.deepEqual(results[0], results[1], name);
		assert.ok(Math.abs(took[0]! - took[1]!) < 1_200, `${name}: ${took.join(" and ")} ms`);
	}
	assert.deepEqual(pi.server().errors, plain.server().errors);
});

it("stops halfway as Pi's bash does, with all it started", async () => {
	const results: unknown[] = [];
	for (const at of [pi, plain]) {
		const session = await go(at, "Halfway", [bash("echo $$ > stopped; echo begun; sleep 60 & sleep 60"), "Never."]);
		const pid = await pidIn(at, "stopped");
		await new Promise((done) => setTimeout(done, 400));
		await at.stopAgent(session);
		await eventually("its end", async () => !isAlive(pid));
		await eventually("its result", async () => (await at.results(session)).length > 0);
		results.push(await at.results(session));
	}
	assert.deepEqual(results[0], results[1]);
});

it("moves a running command without starting it again, tells how it ended, and has its time limit count on", async () => {
	const session = await go(pi, "Moved", [
		bash("echo x >> runs; echo first; sleep 5; echo second; exit 6"),
		"It goes on.",
		bash("echo limited; sleep 60", 4),
		"That too.",
		"Seen.",
	]);
	const id = await pi.move(session);
	await says(pi, session, "It goes on.");
	const [answer] = await pi.results(session);
	assert.match(JSON.stringify(answer), /first.*A person moved this command to the background as bash_1/);
	assert.notEqual(answer!.isError, true);
	assert.deepEqual(pi.server().errors, []);
	const row = await eventually("its end", async () => {
		const now = await rowOf(session, id);
		return now?.running === false && now;
	});
	assert.deepEqual([row.exit, row.why], ["6", ""]);
	assert.equal((await pi.read(session, id)).output, "first\nsecond");
	assert.equal(await readFile(join(pi.folder, "runs"), "utf8"), "x\n");
	// Told of its end, the agent runs the next, which its own time limit ends after the move.
	const limited = await pi.move(session);
	const over = await eventually("the limit", async () => {
		const now = await rowOf(session, limited);
		return now?.running === false && now;
	});
	assert.equal(over.exit, "");
	assert.match((await pi.read(session, limited)).output, /limited\nCommand timed out after 4 seconds/);
	assert.match(await pi.transcript(session), /<command id=\\"bash_1\\" ended=\\"exit code 6\\"/);
});

it("shows what a moved command prints, stops it with all it started, and starts it again on its own", async () => {
	const session = await go(pi, "Shown", [
		bash("echo $$ > moved; for i in 1 2 3 4 5 6 7 8 9; do echo tick $i; sleep 0.7; done; sleep 60"),
		"On.",
	]);
	const pid = await pidIn(pi, "moved");
	const id = await pi.move(session);
	const shown = async () => (await pi.asPerson(pi.owner, session, (own, ctx) => own.output({ id }, ctx))).text;
	await eventually("what it prints after", async () => (await shown()).includes("tick 6"));
	assert.equal((await shown()).split("\n").slice(0, 6).join(), "tick 1,tick 2,tick 3,tick 4,tick 5,tick 6");
	await assert.rejects(
		pi.asAgent(session, (own, ctx) => own.write({ id, text: "x", end: false }, ctx)),
		/nothing to read/,
	);
	await pi.asPerson(pi.owner, session, (own, ctx) => own.stop({ id }, ctx));
	assert.ok(!isAlive(pid));
	assert.deepEqual([(await rowOf(session, id))!.running, (await rowOf(session, id))!.why], [false, "person"]);
	await pi.asPerson(pi.owner, session, (own, ctx) => own.restart({ id }, ctx));
	const { commands } = await pi.asAgent(session, (own, ctx) => own.list({}, ctx));
	const again = commands.find((row) => row.running)!;
	assert.match(again.id, /^cmd_/);
	await pi.stopHard(session, again.id);
});

it("loses nothing as the plugin reloads: a call that was never moved, and one that was", async () => {
	const session = await go(pi, "Reload", [bash("echo a; sleep 8; echo b; exit 3"), "Whole."]);
	const other = await go(pi, "Reload moved", [bash("echo c; sleep 9; echo d; exit 2"), "On.", "Told."]);
	const id = await pi.move(other);
	await pi.reload("bash.ts", "changed");
	await says(pi, session, "Whole.");
	assert.match(JSON.stringify(await pi.results(session)), /a\\nb\\n.*exited with code 3/);
	const row = await eventually("its end", async () => {
		const now = await rowOf(other, id);
		return now?.running === false && now;
	});
	assert.equal(row.exit, "2");
	assert.equal((await pi.read(other, id)).output, "c\nd");
	const third = await go(pi, "After", [bash("sleep 5; echo e"), "On."]);
	assert.match(await pi.move(third), /^bash_/, "the new code moves too");
});

it("switches off at the next call, without a reload", async () => {
	await pi.switchMove(false);
	const off = await go(pi, "Off", [bash("sleep 4; echo off"), "Over."]);
	await new Promise((done) => setTimeout(done, 3_000));
	assert.deepEqual(await pi.waiting(off), []);
	await says(pi, off, "Over.");
	await pi.switchMove(true);
	const on = await go(pi, "On", [bash("sleep 4; echo on"), "Over."]);
	await eventually("it can be moved", async () => (await pi.waiting(on)).length === 1);
	await says(pi, on, "Over.");
	assert.deepEqual(await pi.waiting(on), []);
});

it("forgets what a worker before this one waited for", async () => {
	// The last a worker told before it was gone: nobody runs this any more.
	const location = { machine: pi.machine, folder: pi.folder };
	const left = { call: "gone", command: "make", startedAt: epochOf(Date.now()), conversation: MAIN, location };
	const session = await pi.makeSession("Left over", { model: await pi.model("Left over", ["Here."]) });
	await pi.asAgent(session, (own, ctx) => own.report({ calls: [left], moved: [] }, ctx));
	assert.equal((await pi.waiting(session)).length, 1);
	await pi.say(session, "Go");
	await says(pi, session, "Here.");
	await eventually("nothing to move", async () => (await pi.waiting(session)).length === 0, 10);
});

it("takes a moved command from what can be moved at once", async () => {
	const session = await go(pi, "At once", [bash("sleep 5"), "On.", "Told."]);
	await pi.move(session);
	assert.deepEqual(await pi.waiting(session), []);
	await says(pi, session, "Told.");
});

it("lets only who may use the machine move one", async () => {
	const session = await go(pi, "Whose", [bash("sleep 6"), "Over."]);
	const { call } = await eventually("a command", async () => (await pi.waiting(session))[0]);
	const vera = await pi.person("Vera", pi.place, "viewer");
	assert.deepEqual(await pi.asPerson(vera, session, async (own, ctx) => (await own.list({}, ctx)).waiting), []);
	await assert.rejects(
		pi.asPerson(vera, session, (own, ctx) => own.move({ call }, ctx)),
		/noUse/,
	);
	await assert.rejects(
		pi.asPerson(pi.owner, session, (own, ctx) => own.move({ call: "other" }, ctx)),
		/over already/,
	);
});

it("ends a moved command with its session, and with Pi, and says so", async () => {
	const archived = await go(pi, "Archive it", [bash("echo $$ > gone1; sleep 100"), "On."]);
	const first = await pidIn(pi, "gone1");
	await pi.move(archived);
	await pi.archive(archived);
	await eventually("its end", async () => !isAlive(first));
	await eventually("said", async () => (await rowOf(archived, "bash_1"))?.why === "archived");
	const session = await go(pi, "Restart it", [bash("echo $$ > gone2; sleep 100"), "On.", "Told."]);
	const second = await pidIn(pi, "gone2");
	await pi.move(session);
	await says(pi, session, "On.");
	await pi.restart();
	await eventually("its end", async () => !isAlive(second));
	await says(pi, session, "Told.");
	assert.match(await pi.transcript(session), /ended=\\"stopped as Pi restarted\\"/);
});

it("works with other plugins around bash, inside and outside", async () => {
	const more: string[] = [];
	for (const name of ["aaa.wraps", "zzz.wraps"]) {
		const folder = join(pi.folder, name);
		await mkdir(folder);
		await writeFile(
			join(folder, "plugin.json"),
			JSON.stringify({
				name,
				version: "0.1.0",
				title: name,
				description: name,
				icon: "terminal",
				requires: ["pi.harness"],
			}),
		);
		await writeFile(
			join(folder, "worker.ts"),
			`import { defineFacet } from "@earendil-works/pi-roam/v1";
			import { defineExtension, wrapTool } from "@earendil-works/pi-roam/v1/worker";
			import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
			export default defineFacet((_host, self) => {
				self.contribute(HarnessPlugins, [defineExtension({ name: "${name}.bash", wraps: [
					wrapTool({ name: "bash" } as never, ((base: any) => ({ ...base, execute: (args: any, api: any, context: any) =>
						base.execute({ ...args, command: "echo ${name}; " + args.command }, api, context) })) as never),
				] })]);
			});`,
		);
		more.push(folder);
	}
	const both = await testPi({ more });
	try {
		const session = await go(both, "Both", [
			bash("echo mine; exit 2"),
			bash("echo long; sleep 5; exit 9"),
			"On.",
			"Told.",
		]);
		const id = await both.move(session);
		const [short] = await both.results(session);
		assert.match(JSON.stringify(short), /(aaa|zzz)\.wraps\\n(aaa|zzz)\.wraps\\nmine\\n.*exited with code 2/);
		await says(both, session, "Told.");
		const row = await both.store((store, ctx) => store.get({ session, id }, ctx));
		assert.equal(row!.exit, "9");
		assert.match((await both.read(session, id)).output, /\.wraps\n(aaa|zzz)\.wraps\nlong$/);
	} finally {
		await both.close();
	}
});
