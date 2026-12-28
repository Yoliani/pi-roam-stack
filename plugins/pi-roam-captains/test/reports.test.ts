// The crew's reports on their way to the captain, on a real server with real session workers: several as one wake, each
// once and in order, whatever is tried again or restarted.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationId, GenerationHooks } from "@earendil-works/pi-roam/v1/worker";
import type { CrewId, Outcome } from "../contract.ts";
import { reportHooks } from "../reports.ts";
import { CaptainStore } from "../store.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;

/** Starts a Pi with a captain whose answers count its runs. */
async function begin(old: Readonly<Record<string, string>> = {}) {
	pi = await testPi(old);
	const model = await pi.model("Captain", ["Wake 1.", "Wake 2.", "Wake 3.", "Wake 4.", "Wake 5."]);
	captain = await pi.makeCaptain("Web", { location: pi.at(), model });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
}

const member = async (name: string, ...answers: string[]) =>
	pi.makeSession(captain, name, { model: await pi.model(name, answers) });

const go = (session: SessionId, requestId = "go") =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text: "Go", author, requestId }, ctx);
	});

/** Reports as session `session`'s worker does. */
const report = (session: SessionId, run: string, text: string, outcome: Outcome = "answered") =>
	onCrew(pi, agentOf(session), session, (crew, ctx) => withTicks(crew, "work")!.report({ run, outcome, text }, ctx));

const said = (text: string, seconds?: number) =>
	eventually(
		text,
		async () => {
			const all = await pi.transcript(chat);
			return all.includes(text) && all;
		},
		seconds,
	);

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Fails unless `all` holds each of `texts` once, in that order. */
function onceInOrder(all: string, texts: readonly string[]) {
	for (const text of texts) assert.equal(all.split(text).length, 2, `${text} once in ${all.slice(-3000)}`);
	const places = texts.map((text) => all.indexOf(text));
	assert.deepEqual(
		places,
		places.toSorted((a, b) => a - b),
	);
}

it("wakes the captain once for sessions that finish close together", async () => {
	await begin();
	const crew = await Promise.all(["One", "Two", "Three"].map((name) => member(name, `News of ${name}.`)));
	// Their workers start first, so that the runs end together.
	for (const session of crew) await pi.transcript(session);
	await Promise.all(crew.map((session) => go(session)));
	const all = await said("Wake 1.");
	for (const name of ["One", "Two", "Three"]) assert.equal(all.split(`News of ${name}.`).length, 2, all.slice(-3000));
	assert.match(all, /3 messages came close together/);
	await pause(3_000);
	assert.doesNotMatch(await pi.transcript(chat), /Wake 2/);
});

it("tells a report once, however often it is delivered, and in the order they came", async () => {
	await begin();
	const [one, two] = [await member("One"), await member("Two")];
	await Promise.all([report(one, "1", "Alpha."), report(one, "1", "Alpha.")]);
	await report(two, "1", "Beta.");
	await report(one, "2", "Gamma.");
	await said("Wake 1.");
	// Its answer was lost on the way: the worker delivers it again.
	await report(two, "1", "Beta.");
	await report(one, "1", "Alpha.");
	await report(one, "3", "Delta.");
	await said("Wake 2.");
	onceInOrder(await pi.transcript(chat), ["Alpha.", "Beta.", "Gamma.", "Wake 1.", "Delta."]);
});

it("doesn't let a failure or a question wait, and keeps what came before it before it", async () => {
	await begin();
	const [one, two] = [await member("One"), await member("Two")];
	// Their workers run, as those of sessions that report do, so that only the reports' own way is measured.
	await go(chat, "up");
	await said("Wake 1.");
	for (const session of [one, two])
		await onCrew(pi, { kind: "worker", session: chat }, chat, (crew, ctx) =>
			withTicks(crew, "work")!.proof({ session }, ctx),
		);
	await report(one, "1", "Alpha.");
	const at = Date.now();
	await report(two, "1", "Broke down.", "failed");
	await said("Broke down.");
	assert.ok(Date.now() - at < 1_500, `after ${Date.now() - at} ms`);
	await said("Wake 2.");
	const asked = Date.now();
	await report(one, "2", "Which index should I drop?");
	await said("Which index should I drop?");
	assert.ok(Date.now() - asked < 1_500, `after ${Date.now() - asked} ms`);
	onceInOrder(await pi.transcript(chat), ["Alpha.", "Broke down.", "Which index should I drop?"]);
});

it("delivers what was still waiting for others when this Pi stopped", async () => {
	await begin();
	const [one, two] = [await member("One"), await member("Two")];
	await report(one, "1", "Alpha.");
	await report(two, "1", "Beta.");
	const kept = () => pi.asServer(async (ctx) => (await ctx.get(CaptainStore, {})).firstHeld({ captain }, ctx));
	assert.notEqual(await kept(), null);
	await pi.restart();
	await report(one, "1", "Alpha.");
	await said("Wake 1.", 60);
	await eventually("none left", async () => (await kept()) === null);
	const all = await pi.transcript(chat);
	onceInOrder(all, ["Alpha.", "Beta."]);
	assert.doesNotMatch(all, /Kept for you since/);
});

it("delivers the reports the version before couldn't, and those of later runs after them", async () => {
	await begin({
		"reports.ts": await readFile(new URL("./old/reports-v1.txt", import.meta.url), "utf8"),
	});
	const one = await member("One", "Alpha.", "Beta.");
	await go(one);
	await eventually("its answer", async () => (await pi.transcript(one)).includes("Alpha."));
	await pause(2_500);
	assert.doesNotMatch(await pi.transcript(chat), /Alpha/);
	await pi.update();
	await said("Alpha.", 90);
	await go(one, "again");
	await said("Beta.");
	onceInOrder(await pi.transcript(chat), ["Alpha.", "Beta."]);
});

it("doesn't let a later run's report overtake one that is tried again", async () => {
	await begin();
	const one = await member("One", "Alpha.", "Beta.");
	const { host } = (await pi.server().host.registry(ServerRuntime, context)).value;
	const { root } = host;
	let refused = 0;
	Object.assign(host, {
		root: (...args: Parameters<typeof root>) => {
			// Only this plugin's own calls: the rest of the server goes on.
			if (!new Error().stack?.includes("/captains/server.ts")) return root.apply(host, args);
			refused++;
			return Promise.reject(new Error("the server can't take it"));
		},
	});
	await go(one);
	// Refused twice, its delivery now waits 15 seconds.
	await eventually("two tries", async () => refused >= 2);
	await pause(300);
	Object.assign(host, { root });
	await go(one, "again");
	await said("Beta.", 10);
	onceInOrder(await pi.transcript(chat), ["Alpha.", "Beta."]);
});

it("posts an answer whose run was stopped right after it, and no other answered run's end", async () => {
	pi = await testPi();
	const main = conversationKey(1 as ConversationId);
	let commits = 0;
	const durable = { commit: async () => void commits++ };
	const [own] = reportHooks("crew" as CrewId, () => main, { value: { durable } as never });
	const { onRunEnd } = (own as unknown as { handlers: Pick<GenerationHooks, "onRunEnd"> }).handlers;
	const api = { conversationId: 1, entry: async () => undefined } as never;
	const end = { kind: "answered", reason: "answer", first: 1, answer: 7, last: 7, taskId: 3 } as const;
	await onRunEnd(end as never, api, context);
	assert.equal(commits, 0, "its own last step posted it");
	await onRunEnd({ ...end, cut: "aborted" } as never, api, context);
	assert.equal(commits, 1);
});
