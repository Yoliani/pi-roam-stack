// How a command is followed on a machine that goes away, comes back, or has something left on it: with a machine made up
// for it, as a real one does none of that when asked to.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import type { MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { type Asked, type On, PRINTED_MAX, runCommand } from "../commands.ts";

type OnData = (bytes: Uint8Array, offset: number) => void;
const bytes = (text: string) => new TextEncoder().encode(text);
const failure = (code: string) => Object.assign(new Error(code), { code });

/** A machine whose terminals do what the case says; `closed`: those that were ended. */
function made(terminals: object | undefined, reach: () => void = () => {}) {
	const closed: string[] = [];
	const host = {
		platform: "posix",
		env: {
			canonicalPath: async (path: string) => ({ ok: true, value: path }),
			fileInfo: async (path: string) => ({
				ok: true,
				value: { path, name: "work", kind: "directory", size: 0, mtimeMs: 0 },
			}),
		},
		...(terminals === undefined
			? {}
			: {
					terminals: {
						list: async () => [],
						close: async (_scope: string, id: string) => void closed.push(id),
						...terminals,
					},
				}),
	};
	const things = { pi: async () => "pi", answerOf: async () => ({ kind: "x", implements: Machine.name, ticks: [] }) };
	const on: On = {
		keep: () =>
			({
				reach: async () => {
					reach();
					return host;
				},
			}) as unknown as MachineKeep,
		asServer: (act) => act({ get: async () => things } as never),
		isLive: async (id) => id === "live",
	};
	return { on, closed };
}
const asked = (more: Partial<Asked> = {}): Asked => ({
	id: "run",
	command: {
		line: "true",
		location: { machine: "m" as never, folder: "/work" as never },
		wakes: "fails",
		text: "",
		seconds: 60,
	},
	at: "w" as never,
	startedAt: Date.now(),
	again: false,
	outlives: true,
	isWanted: async () => true,
	...more,
});
const ends = (code: number) => ({ kept: "own", exited: Promise.resolve(code), detach: () => {} });

it("ends what is left of commands nobody waits for before it starts the next", async () => {
	const { on, closed } = made({
		list: async () => ["live", "over"].map((id) => ({ id: `t-${id}`, tag: { id } })),
		open: async () => ends(0),
	});
	const { ran, close } = await runCommand(on, asked(), context);
	assert.equal(ran?.kind, "ran");
	assert.deepEqual(closed, ["t-over"]);
	await close();
	assert.deepEqual(closed, ["t-over", "own"], "and its own once that is stored");
});

it("follows it on from where its output stopped once a lost connection is back", async () => {
	const from: number[] = [];
	const { on } = made({
		open: async ({ onData }: { onData: OnData }) => {
			onData(bytes("one "), 0);
			return { ...ends(0), exited: Promise.reject(failure("closed")) };
		},
		attach: async (at: { from: number; onData: OnData }) => {
			from.push(at.from);
			// The machine repeats some of it.
			at.onData(bytes("ne two"), 1);
			return ends(7);
		},
	});
	const { ran } = await runCommand(on, asked(), context);
	assert.deepEqual(from, [4]);
	assert.ok(ran?.kind === "ran");
	assert.deepEqual([ran.output, ran.result.exit], ["one two", 7]);
});

it("says why it could not be run, and claims no end it doesn't know", async () => {
	const why = async (terminals: object | undefined, more?: Partial<Asked>, reach?: () => void) => {
		const { ran } = await runCommand(made(terminals, reach).on, asked(more), context);
		return ran?.kind === "not" ? ran.why : ran;
	};
	const away = () => {
		throw new Error("no route");
	};
	const rejects = (code: string) => async () => Promise.reject(failure(code));
	assert.equal(await why({}, {}, away), "away");
	assert.equal(await why(undefined), "noKeeping");
	assert.equal(await why({ open: rejects("not_supported") }), "noKeeping");
	assert.equal(await why({ open: rejects("EAGAIN") }), "notStarted");
	assert.equal(await why({}, { again: true }), "checkLost");
	const died = async () => ({ ...ends(0), exited: Promise.reject(failure("ECONNRESET")) });
	assert.equal(await why({ open: died }), "checkLost");
	const gap = async ({ onData }: { onData: OnData }) => {
		onData(bytes("x"), 5);
		return ends(0);
	};
	assert.equal(await why({ open: gap }), "tooMuch");
	const full = async ({ onData }: { onData: OnData }) => {
		onData(new Uint8Array(PRINTED_MAX + 1), 0);
		return ends(0);
	};
	assert.equal(await why({ open: full }), "tooMuch");
});

it("lets a command run on when the server stops, and ends one that was only tried", async () => {
	for (const outlives of [true, false]) {
		const stop = new AbortController();
		const { on, closed } = made({
			open: async () => {
				setTimeout(() => stop.abort(new Error("stopped")), 20);
				return { ...ends(0), exited: new Promise(() => {}) };
			},
		});
		const { withAbortSignal } = await import("@earendil-works/pi-roam/v1");
		await assert.rejects(runCommand(on, asked({ outlives }), withAbortSignal(stop.signal, context)), /stopped/);
		assert.deepEqual(closed, outlives ? [] : ["own"]);
	}
});
