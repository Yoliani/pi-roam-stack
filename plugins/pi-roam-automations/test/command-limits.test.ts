// What bounds a command, and that a restart of Pi neither runs it twice nor loses it: real commands on a real server.
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, it } from "node:test";
import type { AutomationId } from "../own.ts";
import { commandWorld, type World } from "./commands-world.ts";
import { clock, eventually, HOUR, MINUTE, wake } from "./pi.ts";

let pi: World["pi"];
let command: World["command"];
let watcher: World["watcher"];
let turn: World["turn"];
let checking: World["checking"];
let file: World["file"];
let read: World["read"];
let written: World["written"];
let isGone: World["isGone"];
let change: World["change"];
let said: World["said"];
beforeEach(async () => {
	({ pi, command, watcher, turn, checking, file, read, written, isGone, change, said } = await commandWorld());
});
afterEach(async () => {
	const errors = [...pi.server().errors];
	await pi.close();
	assert.deepEqual(errors, []);
});

it("ends a command at its limit with all it started, and one that ended leaves nothing running", async () => {
	const { id } = await watcher(command("sleep 300 & echo $! > child; echo $$ > own; sleep 300", { seconds: 2 }));
	const run = await turn(id);
	assert.deepEqual([run.state, run.result], ["done", { exit: null, timedOut: true, seconds: 2 }]);
	for (const name of ["child", "own"]) await isGone(await read(name));
	await change(id, { command: command("nohup sleep 300 >/dev/null 2>&1 & echo $! > left") });
	assert.equal((await turn(id)).state, "quiet");
	await isGone(await read("left"));
});

it("gives a command nothing to read, and ends one that prints without end", async () => {
	const { id } = await watcher(command("cat; echo $$ > own; yes"));
	const run = await turn(id);
	assert.deepEqual([run.state, run.why, run.result], ["failed", "tooMuch", null]);
	await isGone(await read("own"));
});

it("goes on with a command that ran as Pi stopped, and runs it once", async () => {
	const { id } = await watcher(command("echo x >> ran; while [ ! -e go ]; do sleep 0.2; done; echo late; exit 4"));
	await pi.runNow(id);
	await written("ran");
	await pi.restart();
	assert.equal((await pi.row(id)).last?.state, "checking");
	await writeFile(file("go"), "");
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.result?.exit], ["done", 4]);
	assert.equal(await read("ran"), "x\n");
	assert.equal((await pi.runs(id)).length, 1);
});

it("takes the end of a command that ended while Pi was off", async () => {
	const { session, id } = await watcher(command("echo x >> ran; sleep 1; echo all of it; exit 5"));
	await pi.runNow(id);
	await written("ran");
	await pi.whileOff(() => {});
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.result?.exit, await read("ran")], ["done", 5, "x\n"]);
	assert.match(await said(session), /\| all of it/);
});

it("never starts a command again whose end nobody knows", async () => {
	const { id } = await watcher(command("echo x >> ran"));
	await pi.store(async (store, ctx) => {
		const run = await store.claimNow({ automation: id, now: Date.now() as never }, ctx);
		assert.equal(await store.checking({ run, now: Date.now() as never }, ctx), true);
		assert.equal(await store.checking({ run, now: Date.now() as never }, ctx), false, "once");
	});
	await pi.restart();
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.why, await read("ran")], ["failed", "checkLost", ""]);
	assert.equal((await turn(id)).state, "quiet", "the next one runs");
});

it("ends a command at its limit also while Pi is off (slow)", async () => {
	// The terminal's own limit comes 10 s after the server's.
	const { id } = await watcher(command("sleep 300 & echo $! > child; echo $$ > own; sleep 300", { seconds: 1 }));
	await pi.runNow(id);
	const own = await written("own");
	await pi.whileOff(() => {});
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.result?.timedOut], ["done", true]);
	await isGone(own);
	await change(id, { command: command("sleep 300 & echo $! > child2; echo $$ > own2; sleep 300", { seconds: 1 }) });
	await pi.runNow(id);
	const pids = [await written("own2"), await written("child2")];
	await pi.whileOffFor(async () => {
		for (const pid of pids) await isGone(pid);
	});
	assert.equal((await pi.ended(id, 2)).result?.timedOut, true);
});

it("runs no second command while one goes on; stopped or removed, that ends", async () => {
	const { id } = await watcher(command("echo $$ > own; sleep 300"));
	await pi.runNow(id);
	await checking(id);
	await assert.rejects(pi.runNow(id), /still under way/);
	const due = (await pi.row(id)).nextAt;
	await pi.store(async (store, ctx) => {
		assert.deepEqual((await store.claimDue({ now: (due + 1) as never }, ctx)).runs, []);
	});
	assert.deepEqual(
		(await pi.runs(id)).map(({ skipped }) => skipped),
		[1],
	);
	const first = await written("own");
	await pi.onMine(pi.owner, async (mine, ctx) => mine.stop({ automation: id }, ctx));
	await isGone(first);
	assert.equal((await pi.runs(id))[0]!.state, "stopped");
	await rm(file("own"));
	await pi.runNow(id);
	const second = await written("own");
	await pi.onMine(pi.owner, async (mine, ctx) => mine.remove({ automation: id }, ctx));
	await isGone(second);
	assert.deepEqual(await pi.list(), []);
});

it("starts no agent for a check that was under way as it was paused, but for one asked for by hand", async () => {
	const { session, id } = await watcher(command("while [ ! -e go ]; do sleep 0.2; done; exit 1"));
	clock.forward(HOUR + MINUTE);
	await pi.look();
	await checking(id);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.pause({ automation: id }, ctx));
	await writeFile(file("go"), "");
	assert.equal((await pi.ended(id)).state, "stopped");
	assert.equal(await pi.transcript(session), "");
	await pi.runNow(id);
	assert.equal((await pi.ended(id, 2)).state, "done");
});

it("runs at most eight at once: the ninth waits for its turn", async () => {
	const session = await pi.makeSession("Desk", {});
	const made: AutomationId[] = [];
	for (let at = 0; at < 9; at++)
		made.push(await pi.make({ target: wake(session), command: command("while [ ! -e go ]; do sleep 0.2; done") }));
	for (const id of made) await pi.runNow(id);
	const states = async () => (await pi.list()).map(({ last }) => last?.state).sort();
	await eventually("eight", async () => (await states()).filter((state) => state === "checking").length === 8);
	assert.deepEqual(
		(await states()).filter((state) => state !== "checking"),
		["claimed"],
	);
	await writeFile(file("go"), "");
	await eventually("all", async () => (await states()).every((state) => state === "quiet"));
});
