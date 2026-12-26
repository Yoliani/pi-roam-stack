// The memory guard on real processes: what it passes on, what it counts, and what it ends.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { heldOnLinux, heldOnMac, processesOnLinux, treeOf } from "../memory-guard.ts";

const GUARD = join(import.meta.dirname, "../memory-guard.ts");
const MB = 1024 ** 2;
const folder = mkdtempSync(join(tmpdir(), "memory-guard-"));
after(() => rmSync(folder, { recursive: true, force: true }));

/** Starts the guard over a Node script. */
function start(script: string, env: Record<string, string> = {}, args: readonly string[] = []) {
	const child = spawn(process.execPath, [GUARD, process.execPath, "-e", script, ...args], {
		env: { ...process.env, TEST_MEMORY_LIMIT_GB: "", TEST_MEMORY_PEAK: "", ...env },
	});
	let out = "";
	let err = "";
	child.stdout.on("data", (text) => (out += text));
	child.stderr.on("data", (text) => (err += text));
	const ended = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
		child.once("close", (code) => resolve({ code, out, err })),
	);
	return { child, ended };
}

/** Whether `pid` still runs. On Linux one that was ended keeps its number until it is collected: its state says so. */
const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		if (process.platform !== "linux") return true;
		const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
		return !/^[ZX]/.test(stat.slice(stat.lastIndexOf(")") + 2));
	} catch {
		return false;
	}
};
async function until<T>(read: () => T | undefined | false): Promise<T> {
	for (let round = 0; round < 200; round++) {
		const value = read();
		if (value) return value;
		await sleep(50);
	}
	throw new Error("it never came");
}
const pidIn = (path: string) => () => {
	try {
		return Number(readFileSync(path, "utf8")) || undefined;
	} catch {
		return undefined;
	}
};
/** A script's line that takes 50 MB of real memory every 50 ms, a gigabyte a second. */
const GROW = "const kept = []; setInterval(() => kept.push(Buffer.alloc(50 * 1024 ** 2, 7)), 50);";

it("passes on the output, the arguments and the exit code", async () => {
	const script = 'console.log(process.argv.slice(1).join("|")); console.error("bad"); process.exitCode = 7;';
	const { code, out, err } = await start(script, {}, ["a b", "$HOME", '"*.ts"']).ended;
	assert.deepEqual([code, out, err], [7, 'a b|$HOME|"*.ts"\n', "bad\n"]);
	assert.equal((await start("").ended).code, 0);
});

it("passes on what is typed", async () => {
	const { child, ended } = start("process.stdin.pipe(process.stdout)");
	child.stdin!.end("hello");
	assert.equal((await ended).out, "hello");
});

it("fails when the command can't start or is ended by a signal", async () => {
	const child = spawn(process.execPath, [GUARD, "no-such-command-here"], { stdio: "ignore" });
	assert.equal(await new Promise((resolve) => child.once("exit", resolve)), 1);
	assert.equal((await start('process.kill(process.pid, "SIGKILL")').ended).code, 137);
});

it("refuses a limit that is no number", async () => {
	const { code, err } = await start("", { TEST_MEMORY_LIMIT_GB: "four" }).ended;
	assert.equal(code, 1);
	assert.match(err, /TEST_MEMORY_LIMIT_GB is "four"/);
});

it("ends a run that grows a gigabyte a second soon after its limit, and names both", async () => {
	const at = join(folder, "grows");
	const { code, err } = await start(`require("fs").writeFileSync(${JSON.stringify(at)}, "" + process.pid); ${GROW}`, {
		TEST_MEMORY_LIMIT_GB: "0.4",
	}).ended;
	assert.equal(code, 1);
	const [, limit, peak] = /limit of ([\d.]+) GB, at least ([\d.]+) GB at the peak/.exec(err) ?? [];
	assert.equal(limit, "0.4");
	assert.ok(Number(peak) >= 0.4 && Number(peak) < 1.2, `${peak} GB`);
	assert.match(err, /assert\.ok\(element === null\)/);
	assert.ok(!isAlive(pidIn(at)()!));
});

it("adds up all processes, and ends those in groups of their own whose parent is gone", async () => {
	const at = join(folder, "far");
	// The command starts one in a group of its own, that starts the one that grows and ends.
	const far = `require("fs").writeFileSync(${JSON.stringify(at)}, "" + process.pid); ${GROW}`;
	const middle = `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(far)}], { stdio: "ignore" }).unref(); setTimeout(() => process.exit(), 600);`;
	const script = `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(middle)}], { detached: true, stdio: "ignore" }); setInterval(() => {}, 1000);`;
	const { code, err } = await start(script, { TEST_MEMORY_LIMIT_GB: "0.8" }).ended;
	assert.equal(code, 1, err);
	assert.match(err, /limit of 0\.8 GB/);
	assert.ok(!isAlive(pidIn(at)()!));
});

it("leaves nothing behind after a run that ended well, and says so", async () => {
	const at = join(folder, "left");
	const script = `const left = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" }); left.unref(); require("fs").writeFileSync(${JSON.stringify(at)}, "" + left.pid); setTimeout(() => {}, 1500);`;
	const { code, err } = await start(script, { TEST_MEMORY_PEAK: "1" }).ended;
	assert.equal(code, 0);
	assert.match(err, /ended 1 process the tests left behind/);
	assert.match(err, /[\d.]+ GB at the peak, of 6\.0 GB/);
	assert.ok(!isAlive(pidIn(at)()!));
});

for (const [name, code] of [
	["SIGINT", 130],
	["SIGTERM", 143],
] as const)
	it(`passes on ${name}, and ends what doesn't listen`, async () => {
		const polite = join(folder, `polite-${name}`);
		const listening = `require("fs").writeFileSync(${JSON.stringify(polite)}, "" + process.pid); process.on("${name}", () => { console.log("told"); process.exit(3); }); setInterval(() => {}, 1000);`;
		const one = start(listening);
		await until(pidIn(polite));
		one.child.kill(name);
		const { code: told, out } = await one.ended;
		assert.deepEqual([told, out], [code, "told\n"]);
		const deaf = join(folder, `deaf-${name}`);
		const two = start(
			`require("fs").writeFileSync(${JSON.stringify(deaf)}, "" + process.pid); process.on("${name}", () => {}); setInterval(() => {}, 1000);`,
		);
		const pid = await until(pidIn(deaf));
		two.child.kill(name);
		assert.equal((await two.ended).code, code);
		assert.ok(!isAlive(pid));
	});

it("counts what a process holds, about as much as it took", { skip: process.platform === "win32" }, async () => {
	const at = join(folder, "holds");
	const script = `const kept = Buffer.alloc(300 * 1024 ** 2, 7); require("fs").writeFileSync(${JSON.stringify(at)}, "" + process.pid); setInterval(() => kept.length, 1000);`;
	const child: ChildProcess = spawn(process.execPath, ["-e", script], { stdio: "ignore" });
	try {
		const pid = await until(pidIn(at));
		const readings =
			process.platform === "darwin" ? [await heldOnMac([pid]), await heldOnMac([pid], "/no/perl")] : [heldOnLinux([pid])];
		for (const held of readings) {
			const megabytes = held.get(pid)! / MB;
			assert.ok(megabytes > 300 && megabytes < 450, `${megabytes} MB`);
		}
	} finally {
		child.kill("SIGKILL");
	}
});

it("counts swapped memory on Linux, and no file's", () => {
	const proc = join(folder, "proc");
	for (const [pid, stat, status] of [
		[
			"12",
			"12 (node (a) b) S 1 12 12 0 -1 4194304 1 0 0 0 1 1 0 0 20 0 1 0 98765 1 1",
			"Name:\tnode\nVmRSS:\t  900000 kB\nRssAnon:\t  100000 kB\nRssFile:\t  800000 kB\nVmSwap:\t  500000 kB\n",
		],
		["13", "13 (gone) Z 12 12 12 0 -1 4194304 1 0 0 0 1 1 0 0 20 0 1 0 98766 1 1", "Name:\tgone\n"],
	] as const) {
		mkdirSync(join(proc, pid), { recursive: true });
		writeFileSync(join(proc, pid, "stat"), stat);
		writeFileSync(join(proc, pid, "status"), status);
	}
	mkdirSync(join(proc, "sys"));
	assert.deepEqual(processesOnLinux(proc), [{ pid: 12, parent: 1, group: 12, started: "98765" }]);
	assert.deepEqual([...heldOnLinux([12, 99], proc)], [[12, 600_000 * 1024]]);
});

it("never takes a stranger for its own when a number comes again", () => {
	const at = (pid: number, parent: number, group: number, started: string) => ({ pid, parent, group, started });
	const tree = treeOf(10, 5);
	const pids = (now: Parameters<typeof tree>[0]) => tree(now).map(({ pid }) => pid);
	const shell = at(5, 1, 5, "a");
	assert.deepEqual(pids([shell, at(10, 9, 5, "b"), at(11, 10, 11, "c"), at(7, 1, 7, "a")]), [10, 11]);
	// 11 ended, but left 12 in its group; 7 and the shell are none of its own.
	assert.deepEqual(pids([shell, at(10, 9, 5, "b"), at(12, 1, 11, "d"), at(7, 1, 7, "a")]), [10, 12]);
	// All ended, and their numbers belong to others now.
	assert.deepEqual(pids([shell]), []);
	assert.deepEqual(pids([shell, at(10, 1, 10, "x"), at(12, 1, 12, "y"), at(13, 1, 11, "z")]), []);
});
