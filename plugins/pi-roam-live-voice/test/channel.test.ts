// A call's life: its heartbeat, playback drains, end, transfer and hang-up when nobody speaks, on a mocked clock.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { LOST_MS, voiceChannel } from "../channel.ts";
import { conceal } from "../conceal.ts";
import type { VoiceEvent } from "../contract.ts";
import type { VoiceSession } from "../provider.ts";

type Transport = Parameters<Parameters<typeof voiceChannel>[1]>[1];
type Active = Parameters<Parameters<typeof voiceChannel>[1]>[2];
const MINUTE = 60_000;

let events: VoiceEvent[];
let transport: Transport;
let active: Active;
let notices: string[];
let closed: number;
let announced: string[];
let muted: boolean[];

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
	events = [];
	notices = [];
	announced = [];
	muted = [];
	closed = 0;
});
afterEach(() => mock.timers.reset());

/** Lets promises settle; the clock stands still. */
const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};
const types = () => events.map(({ type }) => type);
const last = () => events.at(-1);
/** Time passes with the page alive. */
function pass(channel: ReturnType<typeof voiceChannel>, ms: number) {
	for (let left = ms; left > 0; left -= 10_000) {
		mock.timers.tick(Math.min(left, 10_000));
		if (types().includes("ended") || types().includes("error")) return;
		channel.input({ type: "ping" });
	}
}

function channelWith(more: Partial<VoiceSession> = {}, idleMs?: number) {
	return voiceChannel(
		(event) => events.push(event),
		async (_request, given, now) => {
			transport = given;
			active = now;
			const live: VoiceSession = {
				audio() {},
				announce: (text) => announced.push(text),
				outcome() {},
				mute: (value) => muted.push(value),
				close() {
					closed++;
				},
				...more,
			};
			return { live, notice: async (state) => void notices.push(state), idleMs };
		},
	);
}
async function calling(idleMs?: number, more?: Partial<VoiceSession>) {
	const channel = channelWith(more, idleMs);
	channel.start({ mode: "call" });
	await settle();
	channel.input({ type: "connected" });
	return channel;
}

it("starts once, says so in the conversation, and ends everything on close", async () => {
	const channel = await calling();
	assert.deepEqual(types(), ["ready"]);
	assert.throws(() => channel.start({ mode: "call" }), /Start a new/);
	await channel.close();
	await channel.close();
	assert.deepEqual([notices, closed, transport.signal.aborted], [["active", "ended"], 1, true]);
	assert.throws(() => channel.input({ type: "ping" }), /ended/);
});

it("ends a call whose page went silent, and keeps one that pings once a minute", async () => {
	const channel = await calling();
	for (let minute = 0; minute < 5; minute++) {
		mock.timers.tick(MINUTE);
		channel.input({ type: "ping" });
	}
	assert.deepEqual(types(), ["ready"]);
	mock.timers.tick(LOST_MS);
	assert.deepEqual(last(), { type: "error", message: "Voice connection lost." });
	assert.equal(closed, 1);
});

it("lets go of a provider that connects after the caller hung up", async () => {
	const channel = channelWith();
	channel.start({ mode: "call" });
	await channel.close();
	await settle();
	assert.deepEqual([closed, events, notices], [1, [], []]);
});

it("waits for playback, a later mark standing for the earlier ones, and gives up after a minute", async () => {
	const channel = await calling();
	let drained = 0;
	void transport.drain().then(() => drained++);
	void transport.drain().then(() => drained++);
	const marks = events.flatMap((event) => (event.type === "drain" ? [event.id] : []));
	channel.input({ type: "drained", id: "unknown" });
	await settle();
	assert.equal(drained, 0);
	channel.input({ type: "drained", id: marks[1] ?? "" });
	await settle();
	assert.equal(drained, 2);
	void transport.drain();
	pass(channel, MINUTE);
	assert.deepEqual(last(), { type: "error", message: "Voice playback timed out." });
});

it("moves a caller once the page did, and tells the agent why when it could not", async () => {
	const channel = await calling();
	const to = {
		session: "s2" as SessionId,
		conversation: null,
		from: { session: "s1" as SessionId, agent: "main", name: "Shop" },
		note: "",
	};
	const refused = transport.move(to);
	const id = () => events.flatMap((event) => (event.type === "transfer" ? [event.id] : [])).at(-1) ?? "";
	channel.input({ type: "moved", id: id(), error: "Not allowed there." });
	await assert.rejects(refused, /Not allowed there/);
	assert.equal(closed, 0, "a failed move leaves the call where it was");
	const moved = transport.move(to);
	channel.input({ type: "moved", id: id() });
	await moved;
	const cut = transport.move(to);
	void channel.close();
	await assert.rejects(cut, /ended first/);
});

it("connects a passed caller only once the page let go of the other call", async () => {
	const channel = await calling();
	let over = false;
	void transport.takeOver().then(() => {
		over = true;
	});
	await settle();
	assert.equal(over, false);
	const prepared = events.find((event) => event.type === "prepared");
	channel.input({ type: "activate", id: prepared?.type === "prepared" ? prepared.id : "" });
	await settle();
	assert.equal(over, true);
});

it("refuses broken microphone audio", async () => {
	const channel = await calling();
	channel.input({ type: "audio", data: "AAA" });
	assert.deepEqual(last(), { type: "error", message: "Invalid microphone data." });
});

it("hides credentials in every message to the page", async () => {
	await calling();
	transport.conceal("very-secret-token");
	transport.emit({ type: "notice", message: "Refused very-secret-token" });
	assert.deepEqual(last(), { type: "notice", message: "Refused [hidden]" });
	transport.end(new Error("Incorrect API key provided: sk-proj-abc***xyz."));
	assert.deepEqual(last(), { type: "error", message: "Incorrect API key provided: [hidden]" });
	assert.equal(conceal("Bearer abc.def-ghi went out"), "[hidden] went out");
	assert.equal(conceal("The task-list is fine"), "The task-list is fine");
});

it("warns after the idle time, then hangs up", async () => {
	const channel = await calling(10 * MINUTE);
	pass(channel, 9.5 * MINUTE - 10_000);
	assert.deepEqual(types(), ["ready"]);
	pass(channel, 10_000);
	assert.deepEqual(last(), { type: "idle", seconds: 30 });
	assert.match(announced[0] ?? "", /hangs up in about 30 seconds/);
	// The voice saying so keeps nothing open.
	transport.speaking("assistant");
	transport.emit({ type: "audio", data: "AAAA" });
	pass(channel, 30_000);
	assert.deepEqual(last(), { type: "ended", idle: true });
	await settle();
	assert.deepEqual([closed, notices], [1, ["active", "ended"]]);
});

it("goes on when the caller speaks, mutes, or asks to stay after the warning", async () => {
	const channel = await calling(2 * MINUTE);
	const stay = [
		() => transport.speaking("user"),
		() => channel.input({ type: "mute", muted: true }),
		() => channel.input({ type: "stay" }),
		() => active()?.outcome?.("News"),
	];
	for (const back of stay) {
		pass(channel, 1.5 * MINUTE);
		assert.deepEqual(last(), { type: "idle", seconds: 30 });
		back();
		assert.deepEqual(last(), { type: "idle", seconds: 0 });
	}
	assert.deepEqual(muted, [true]);
	pass(channel, 2 * MINUTE);
	assert.deepEqual(last(), { type: "ended", idle: true });
});

it("stands still while Pi works on a request, and starts again with its answer", async () => {
	const channel = await calling(MINUTE);
	transport.emit({ type: "tasks", pending: 1 });
	pass(channel, 60 * MINUTE);
	assert.deepEqual(types(), ["ready", "tasks"]);
	transport.emit({ type: "tasks", pending: 0 });
	pass(channel, 30_000);
	assert.deepEqual(last(), { type: "idle", seconds: 30 });
	transport.emit({ type: "tasks", pending: 1 });
	pass(channel, 5 * MINUTE);
	assert.ok(!types().includes("ended"), "a request during the warning keeps the call");
});

it("counts from the end of a long answer, but a voice that talks to itself does not hold the call", async () => {
	const channel = await calling(2 * MINUTE);
	// A minute of speech, sent at once.
	transport.emit({ type: "audio", data: "A".repeat(((48 * MINUTE) / 3) * 4) });
	pass(channel, 2 * MINUTE);
	assert.ok(!types().includes("idle"), "the answer took the first minute");
	pass(channel, 30_000);
	assert.equal(types().filter((type) => type === "idle").length, 1);
	channel.input({ type: "stay" });
	let minutes = 0;
	while (!types().includes("ended") && minutes < 20) {
		transport.speaking("assistant");
		pass(channel, 30_000);
		minutes += 0.5;
	}
	assert.equal(minutes, 4, "twice the idle time at most");
});

it("never hangs up by itself when that is off", async () => {
	const channel = await calling(undefined);
	pass(channel, 600 * MINUTE);
	assert.deepEqual(types(), ["ready"]);
});
