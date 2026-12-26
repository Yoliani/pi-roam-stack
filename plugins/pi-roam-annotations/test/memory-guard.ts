// Runs a test command and ends it, with every process it started, once together they hold too much memory:
// `node test/memory-guard.ts <command> [arguments]`. A failing assertion can print a page without end, gigabytes a second,
// past every limit Node has. TEST_MEMORY_LIMIT_GB sets the limit (6), TEST_MEMORY_PEAK=1 has it say the peak.
//
// The same file is in every plugin's test folder, so that each plugin stands alone. Change tools/test-guard/, then run
// `node tools/test-guard/sync.ts`.
//
// What counts is memory a process alone holds, also where the system compressed it or swapped it out, which RSS leaves
// out. macOS: the kernel's physical footprint, as Activity Monitor and footprint(1) show it. Linux: anonymous and swapped.

import { execFile, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { constants } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const GB = 1024 ** 3;
/** The longest and the shortest time between two readings: the closer the limit at the present growth, the shorter. */
const EVERY_MS = 250;
const SOONEST_MS = 10;
/** How long nothing may be read: then nobody watches, and the run ends. */
const BLIND_MS = 10_000;

type Process = { readonly pid: number; readonly parent: number; readonly group: number; readonly started: string };

const command = async (file: string, args: readonly string[]): Promise<string> =>
	(await run(file, args, { env: { ...process.env, LC_ALL: "C" }, maxBuffer: 64 * 1024 ** 2, timeout: 2_000 })).stdout;

/** Every process that runs now, but those that ended and wait to be collected. */
const processes = async (): Promise<Process[]> =>
	process.platform === "linux" ? processesOnLinux() : processesOnMac();

async function processesOnMac(): Promise<Process[]> {
	const found: Process[] = [];
	for (const line of (await command("ps", ["-axo", "pid=,ppid=,pgid=,stat=,lstart="])).split("\n")) {
		const [pid, parent, group, state, ...started] = line.trim().split(/\s+/);
		if (state === undefined || state.startsWith("Z")) continue;
		found.push({ pid: Number(pid), parent: Number(parent), group: Number(group), started: started.join(" ") });
	}
	return found;
}

/** From /proc itself: a small image may have no ps. */
export function processesOnLinux(proc = "/proc"): Process[] {
	const found: Process[] = [];
	for (const pid of readdirSync(proc)) {
		if (!/^\d+$/.test(pid)) continue;
		let stat: string;
		try {
			stat = readFileSync(`${proc}/${pid}/stat`, "utf8");
		} catch {
			continue;
		}
		// The name before the last bracket may hold anything, brackets and spaces too.
		const [state, parent, group, ...rest] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
		if (state === "Z" || state === "X") continue;
		found.push({ pid: Number(pid), parent: Number(parent), group: Number(group), started: rest[16]! });
	}
	return found;
}

/**
 * proc_info(PROC_INFO_CALL_PIDRUSAGE, pid, RUSAGE_INFO_V0): `ri_phys_footprint` stands after a 16 byte id and seven
 * counters. Node has no way to it, and perl comes with macOS; footprint(1) and top(1) take twenty times as long.
 */
const FOOTPRINT = `for my $pid (@ARGV) {
	my $info = "\\0" x 512;
	print "$pid ", unpack("Q", substr($info, 72, 8)), "\\n" if syscall(336, 9, $pid + 0, 0, 0, $info, 0) == 0;
}`;
const UNITS: Readonly<Record<string, number>> = { B: 1, K: 1024, M: 1024 ** 2, G: GB };

/** The bytes that each of `pids` holds on macOS; one that ended meanwhile is left out. */
export async function heldOnMac(pids: readonly number[], perl = "/usr/bin/perl"): Promise<Map<number, number>> {
	const held = new Map<number, number>();
	try {
		for (const line of (await command(perl, ["-e", FOOTPRINT, ...pids.map(String)])).split("\n")) {
			const [pid, bytes] = line.split(" ").map(Number);
			if (pid && bytes) held.set(pid, bytes);
		}
	} catch {
		// No perl: as below.
	}
	if (held.size > 0) return held;
	const wanted = new Set(pids);
	for (const line of (await command("/usr/bin/top", ["-l", "1", "-stats", "pid,mem"])).split("\n")) {
		const [, pid, amount, unit] = /^(\d+)\s+(\d+)([BKMG])/.exec(line) ?? [];
		if (wanted.has(Number(pid))) held.set(Number(pid), Number(amount) * UNITS[unit!]!);
	}
	return held;
}

/** The bytes that each of `pids` holds on Linux; one that ended meanwhile is left out. */
export function heldOnLinux(pids: readonly number[], proc = "/proc"): Map<number, number> {
	const held = new Map<number, number>();
	for (const pid of pids) {
		let status: string;
		try {
			status = readFileSync(`${proc}/${pid}/status`, "utf8");
		} catch {
			continue;
		}
		const kilobytes = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, "m").exec(status)?.[1] ?? 0);
		held.set(pid, (kilobytes("RssAnon") + kilobytes("VmSwap")) * 1024);
	}
	return held;
}

const heldBy = async (pids: readonly number[]) => (process.platform === "darwin" ? heldOnMac(pids) : heldOnLinux(pids));

/**
 * The processes that started from `root`. Each one seen is remembered, by its start too as numbers come again: what it
 * starts, or leaves in a group of its own, stays known after it ended.
 */
export function treeOf(root: number, ownGroup: number) {
	const known = new Map<number, string>();
	const groups = new Set<number>();
	let hasRoot = false;
	return (now: readonly Process[]): Process[] => {
		const alive = new Map(now.map((each) => [each.pid, each]));
		for (const [pid, started] of known) if (alive.get(pid)?.started !== started) known.delete(pid);
		const taken = new Set(now.map(({ group }) => group));
		for (const group of groups) if (!taken.has(group)) groups.delete(group);
		for (let before = -1; before !== known.size; ) {
			before = known.size;
			for (const { pid, parent, group, started } of now) {
				const isRoot = pid === root && !hasRoot;
				if (pid === process.pid || !(isRoot || known.has(parent) || groups.has(group))) continue;
				hasRoot ||= isRoot;
				known.set(pid, started);
				if (group !== ownGroup) groups.add(group);
			}
		}
		return now.filter(({ pid }) => known.has(pid));
	};
}

const signal = (pid: number, name: NodeJS.Signals): void => {
	try {
		process.kill(pid, name);
	} catch {
		// It ended.
	}
};

/**
 * Ends `first` at once, as each moment may cost gigabytes, then all that `tree` finds, also what starts meanwhile;
 * answers how many there were.
 */
async function end(tree: (now: readonly Process[]) => Process[], first: readonly number[] = []): Promise<number> {
	const ended = new Set<number>(first);
	for (const pid of first) signal(pid, "SIGKILL");
	for (let round = 0; round < 40; round++) {
		const left = tree(await processes());
		if (left.length === 0) break;
		for (const { pid } of left) {
			ended.add(pid);
			signal(pid, "SIGKILL");
		}
		await sleep(50);
	}
	return ended.size;
}

function limitOf(value = "6"): number {
	const limit = Number(value);
	if (!(limit > 0)) throw new Error(`TEST_MEMORY_LIMIT_GB is "${value}": give a number of gigabytes, such as 6`);
	return limit * GB;
}

const say = (words: string) => process.stderr.write(`\nmemory guard: ${words}\n`);
const gigabytes = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;

async function guard(file: string, args: readonly string[]): Promise<void> {
	const limit = limitOf(process.env.TEST_MEMORY_LIMIT_GB || undefined);
	// Its own group has who called it, too: that one is never ended.
	const own = (await processes()).find(({ pid }) => pid === process.pid)?.group;
	if (own === undefined) throw new Error("the processes can't be read here");
	const child = spawn(file, args, { stdio: "inherit" });
	const done = new Promise<{ code: number | null; by: NodeJS.Signals | null }>((resolve, reject) => {
		child.once("error", reject);
		child.once("exit", (code, by) => resolve({ code, by }));
	});
	let running = true;
	const over = done.finally(() => {
		running = false;
	});
	over.catch(() => undefined);
	let asked: NodeJS.Signals | undefined;
	for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
		process.on(name, async () => {
			if (asked !== undefined) return;
			asked = name;
			// A terminal's Ctrl+C reaches the command by itself: told only if it wasn't, and ended if it doesn't listen.
			await Promise.race([over, sleep(1_000)]);
			if (running) signal(child.pid!, name);
			await Promise.race([over, sleep(5_000)]);
			if (running) await end(tree);
		});
	const tree = treeOf(child.pid ?? -1, own);
	let peak = 0;
	let readAt = Date.now();
	let last = 0;
	let seen: number[] = [];
	let why: string | undefined;
	while (running && why === undefined) {
		let wait = EVERY_MS;
		try {
			const all = tree(await processes());
			seen = all.map(({ pid }) => pid);
			const held = await heldBy(seen);
			if (held.size === 0 && all.length > 0) throw new Error("nothing could be read");
			const sum = [...held.values()].reduce((total, bytes) => total + bytes, 0);
			peak = Math.max(peak, sum);
			const now = Date.now();
			const growth = (sum - last) / Math.max(1, now - readAt);
			if (growth > 0) wait = Math.min(EVERY_MS, Math.max(SOONEST_MS, (limit - sum) / growth / 4));
			readAt = now;
			last = sum;
			if (sum > limit)
				why =
					`stopped the tests: they took more memory than the limit of ${gigabytes(limit)}, at least ${gigabytes(peak)} at the peak, ` +
					"in all their processes.\nMost often an assertion compares an element, as in assert.equal(element, null): write " +
					"assert.ok(element === null).\nIf they need more, set TEST_MEMORY_LIMIT_GB.";
		} catch (error) {
			if (running && Date.now() - readAt > BLIND_MS) why = `stopped the tests: their memory can't be read. ${error}`;
		}
		if (why === undefined) await Promise.race([over.catch(() => undefined), sleep(wait)]);
	}
	if (why !== undefined) {
		await end(tree, seen);
		say(why);
		process.exit(1);
	}
	const { code, by } = await over;
	// What was told to end as the command did gets a moment for it.
	for (let round = 0; round < 20 && tree(await processes()).length > 0; round++) await sleep(100);
	const left = await end(tree);
	if (left > 0) say(`ended ${left} ${left === 1 ? "process" : "processes"} the tests left behind`);
	if (process.env.TEST_MEMORY_PEAK) say(`${gigabytes(peak)} at the peak, of ${gigabytes(limit)}`);
	const name = asked ?? by;
	process.exit(name === null ? (code ?? 1) : 128 + constants.signals[name]);
}

if (import.meta.main) {
	const [file, ...args] = process.argv.slice(2);
	try {
		if (file === undefined) throw new Error("name the command to run");
		await guard(file, args);
	} catch (error) {
		say(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}
