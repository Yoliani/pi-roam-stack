// What runs, when and how often, on a real server with real session workers and a scripted model. The server's clock is
// moved on, never waited for. Each case has a server of its own: they stop it, restart it, or change its clock.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Request, RequestInbox } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { taskText } from "../engine.ts";
import { type AutomationId, NEW_SESSIONS_MAX, type Owner, type RunId } from "../own.ts";
import { automationsPlugin } from "../plugin.ts";
import { clock, eventually, fresh, HOUR, MINUTE, script, type TestPi, testPi, wake } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(async () => {
	const errors = [...pi.server().errors];
	await pi.close();
	assert.deepEqual(errors, []);
});

/** How often `text` stands in `whole`. */
const count = (whole: string, text: string) => whole.split(text).length - 1;
const TASK = "Look at the news";
/** A run that goes on for `seconds`, then answers. */
const slow = (seconds: number, answer = "Done at last.") => [
	callAnswer("bash", { command: `sleep ${seconds}` }),
	answer,
];
const working = (automation: AutomationId) =>
	eventually("the run at work", async () => {
		const [run] = await pi.runs(automation);
		return run?.state === "working" && run.model !== "" && run;
	});

it("starts a new session for each run, as the person's own, and keeps its next time when run by hand", async () => {
	await pi.defaults(["All quiet.", "Still quiet."]);
	const id = await pi.make({ target: fresh(pi.place) });
	const before = await pi.row(id);
	assert.equal(before.model?.model, "faux-1");
	await pi.runNow(id);
	const run = await pi.ended(id);
	assert.deepEqual(
		[run.state, run.cause, run.why, run.answer, run.model, run.skipped],
		["done", "hand", "", "All quiet.", "faux-1", 0],
	);
	const [made] = await pi.sessionsIn();
	assert.deepEqual([made?.session, made?.name], [run.session, "News"]);
	assert.equal((await pi.row(id)).nextAt, before.nextAt);
	const said = await pi.transcript(run.session!);
	assert.equal(count(said, TASK), 1);
	assert.match(said, /plugin=\\"edgardo.automations\\" name=\\"News\\"/);
	await pi.runNow(id);
	assert.notEqual((await pi.ended(id, 2)).session, run.session);
	assert.equal((await pi.sessionsIn()).length, 2);
});

it("runs when its time comes, and sets the next one on its own slots", async () => {
	await pi.defaults(["All quiet."]);
	const id = await pi.make({ target: fresh(pi.place) });
	const { nextAt } = await pi.row(id);
	await pi.look();
	assert.deepEqual(await pi.runs(id), []);
	clock.forward(HOUR + 5 * MINUTE);
	await pi.look();
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.cause, run.dueAt], ["done", "time", nextAt]);
	assert.equal((await pi.row(id)).nextAt, nextAt + HOUR);
	await pi.look();
	assert.equal((await pi.runs(id)).length, 1);
});

it("runs once for all it missed while the Pi was off", async () => {
	await pi.defaults(["All quiet."]);
	const hourly = await pi.make({ target: fresh(pi.place) });
	const daily = await pi.make({
		name: "Daily",
		when: { kind: "clock", time: "09:00", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], zone: "UTC" },
		target: fresh(pi.place),
	});
	const { nextAt } = await pi.row(hourly);
	await pi.whileOff(() => clock.forward(72 * HOUR));
	for (const id of [hourly, daily]) {
		assert.equal((await pi.ended(id)).state, "done");
		assert.equal((await pi.runs(id)).length, 1);
		assert.ok((await pi.row(id)).nextAt > Date.now());
	}
	assert.equal(((await pi.row(hourly)).nextAt - nextAt) % HOUR, 0, "its slots stay");
	assert.match(await pi.transcript((await pi.runs(hourly))[0]!.session!), /started late/);
	await pi.restart();
	await pi.look();
	assert.equal((await pi.sessionsIn()).length, 2);
});

it("runs a single time once, also when that passed while the Pi was off, and never again", async () => {
	await pi.defaults(["Called."]);
	const day = new Date(Date.now() + 24 * HOUR).toISOString().slice(0, 10);
	const id = await pi.make({ when: { kind: "once", day, time: "12:00", zone: "UTC" }, target: fresh(pi.place) });
	await pi.whileOff(() => clock.forward(72 * HOUR));
	assert.equal((await pi.ended(id)).state, "done");
	assert.equal((await pi.row(id)).nextAt, 0);
	await pi.whileOff(() => clock.forward(72 * HOUR));
	await pi.look();
	assert.equal((await pi.runs(id)).length, 1);
	assert.equal((await pi.sessionsIn()).length, 1);
});

it("goes on with a run at work after a restart, in the same session", async () => {
	await pi.defaults(slow(4));
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.runNow(id);
	const { session } = await working(id);
	await pi.restart();
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.answer, run.session], ["done", "Done at last.", session]);
	assert.equal(count(await pi.transcript(session!), TASK), 1);
	assert.equal((await pi.sessionsIn()).length, 1);
	assert.equal((await pi.runs(id)).length, 1);
});

it("places a task once when the Pi stopped while it was sent, whether it had arrived or not", async () => {
	const model = await pi.model("Desk", ["Read it."]);
	for (const arrived of [true, false]) {
		const session = await pi.makeSession(`Desk ${arrived}`, { model });
		const id = await pi.make({ target: wake(session) });
		// Claimed and marked as sending, as the engine does right before it sends.
		const run = await pi.store((store, ctx) => store.claimNow({ automation: id, now: Date.now() as never }, ctx));
		const sending = { run, session, conversation: "1" as never, born: false, now: Date.now() as never };
		await pi.store((store, ctx) => store.sending(sending, ctx));
		if (arrived) {
			const row = (await pi.store((store, ctx) => store.run({ run }, ctx)))!;
			await pi.asServer(async (ctx) =>
				(await ctx.get(SessionControl, { session })).send(
					{
						conversation: "1" as never,
						text: taskText(row),
						author: { kind: "plugin", plugin: automationsPlugin.name, name: "News" },
						entry: { kind: "edgardo.automations.run", data: { run, task: TASK } },
						requestId: run,
						whenBusy: "followUp",
					},
					ctx,
				),
			);
			// Stopped later than that: Pi's own request to a model is not what is tried here.
			await eventually("its answer", async () => (await pi.transcript(session)).includes("Read it."));
		}
		await pi.restart();
		const end = await pi.ended(id);
		assert.deepEqual([end.state, end.why, end.detail], ["done", "", ""]);
		assert.equal(count(await pi.transcript(session), TASK), 1);
	}
});

it("doesn't make a session twice: a run cut off while its session was made has failed", async () => {
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.store(async (store, ctx) => {
		const run = await store.claimNow({ automation: id, now: Date.now() as never }, ctx);
		assert.equal(await store.making({ run, now: Date.now() as never, max: 5 }, ctx), true);
	});
	await pi.restart();
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.why, run.session], ["failed", "interrupted", null]);
	assert.deepEqual(await pi.sessionsIn(), []);
});

it("pauses and says why when the person may start no sessions there any more, and runs again once they may", async () => {
	await pi.defaults(["All quiet."]);
	const ben = await pi.person("Ben", pi.place);
	const id = await pi.make({ target: fresh(pi.place) }, ben);
	await pi.setRole(ben, pi.place, "viewer");
	clock.forward(HOUR + MINUTE);
	await pi.look();
	const run = await eventually("the end", async () => {
		const [newest] = await pi.runs(id, ben);
		return newest?.endedAt !== 0 && newest;
	});
	assert.deepEqual([run.state, run.why], ["failed", "placeAccess"]);
	assert.equal((await pi.row(id, ben)).paused, "placeAccess");
	assert.deepEqual(await pi.sessionsIn(), []);
	await assert.rejects(
		pi.onMine(ben, async (mine, ctx) => mine.resume({ automation: id }, ctx)),
		/placeAccess/,
	);
	await pi.setRole(ben, pi.place, "editor");
	await pi.onMine(ben, async (mine, ctx) => mine.resume({ automation: id }, ctx));
	assert.equal((await pi.row(id, ben)).paused, "");
	await pi.runNow(id, ben);
	await eventually("its answer", async () => (await pi.runs(id, ben))[0]!.answer === "All quiet.");
	assert.equal((await pi.sessionsIn()).length, 1);
});

it("wakes no session its person may not write to, nor one that is archived or gone", async () => {
	const model = await pi.model("Desk", ["Read it."]);
	const ben = await pi.person("Ben", pi.place);
	const session = await pi.makeSession("Desk", { model });
	const id = await pi.make({ target: wake(session) }, ben);
	const failsBy = async (why: string, runs: number) => {
		await pi.runNow(id, ben);
		const run = await eventually(why, async () => {
			const found = await pi.runs(id, ben);
			return found.length === runs && found[0]!.endedAt !== 0 && found[0];
		});
		assert.deepEqual([run.state, run.why], ["failed", why]);
	};
	await pi.setRole(ben, pi.place, "viewer");
	await failsBy("sessionAccess", 1);
	assert.equal((await pi.row(id, ben)).paused, "sessionAccess");
	await pi.setRole(ben, pi.place, "editor");
	await pi.archive(session, true);
	await failsBy("sessionArchived", 2);
	await pi.archive(session, false);
	await pi.delete(session);
	await failsBy("sessionGone", 3);
});

it("starts no second run while the last one goes on, and counts what it left out", async () => {
	await pi.defaults(slow(60));
	const id = await pi.make({ target: fresh(pi.place) });
	clock.forward(HOUR + MINUTE);
	await pi.look();
	await working(id);
	await assert.rejects(pi.runNow(id), /still under way/);
	for (const skipped of [1, 2]) {
		clock.forward(HOUR);
		await pi.look();
		const runs = await pi.runs(id);
		assert.deepEqual([runs.length, runs[0]!.skipped], [1, skipped]);
	}
	assert.ok((await pi.row(id)).nextAt > Date.now());
	assert.equal((await pi.sessionsIn()).length, 1);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.stop({ automation: id }, ctx));
	const [run] = await pi.runs(id);
	assert.equal(run!.state, "stopped");
	await eventually("its session at rest", async () =>
		pi.asServer(async (ctx) => {
			const control = await ctx.get(SessionControl, { session: run!.session! });
			return (await control.answer({}, ctx)).state === "idle";
		}),
	);
	assert.equal((await pi.row(id)).paused, "", "stopping a run pauses nothing");
});

it("makes no session for a run stopped before that", async () => {
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.store(async (store, ctx) => {
		const now = Date.now() as never;
		const run = await store.claimNow({ automation: id, now }, ctx);
		const rest = { why: "", detail: "", answer: "", model: "", pause: "" } as const;
		await store.end({ run, state: "stopped", ...rest, now }, ctx);
		assert.equal(await store.making({ run, now, max: 5 }, ctx), false);
	});
	assert.equal((await pi.runs(id))[0]!.state, "stopped");
});

it("pauses after three failed runs in a row, and only then", async () => {
	await pi.defaults(["All quiet."]);
	// Its folder goes: none of its sessions can be made.
	const folder = await pi.subfolder("gone");
	const id = await pi.make({ target: { kind: "new", place: pi.place, location: folder.location, model: null } });
	await folder.remove();
	for (const turn of [1, 2, 3]) {
		assert.equal((await pi.row(id)).paused, "");
		clock.forward(HOUR + MINUTE);
		await pi.look();
		const run = await pi.ended(id, turn);
		assert.deepEqual([run.state, run.why], ["failed", "notMade"]);
	}
	assert.equal((await pi.row(id)).paused, "failures");
	clock.forward(5 * HOUR);
	await pi.look();
	assert.equal((await pi.runs(id)).length, 3);
	// A success in between starts the count anew.
	await folder.restore();
	await pi.onMine(pi.owner, async (mine, ctx) => mine.resume({ automation: id }, ctx));
	const { runs } = { runs: await pi.runs(id) };
	assert.equal(runs.length, 3);
	const end = (state: "done" | "failed") =>
		pi.store(async (store, ctx) => {
			const run = await store.claimNow({ automation: id, now: Date.now() as never }, ctx);
			const rest = { why: "", detail: "", answer: "", model: "", pause: "" } as const;
			await store.end({ run, state, ...rest, now: Date.now() as never }, ctx);
		});
	for (const state of ["failed", "failed", "done", "failed", "failed"] as const) await end(state);
	assert.equal((await pi.row(id)).paused, "");
});

it("pauses at the most new sessions a day, and not for waking one", async () => {
	const model = await pi.defaults(["All quiet."]);
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.store(async (store, ctx) => {
		for (let made = 0; made < NEW_SESSIONS_MAX; made++) {
			const now = Date.now() as never;
			const run = await store.claimNow({ automation: id, now }, ctx);
			assert.equal(await store.making({ run, now, max: NEW_SESSIONS_MAX }, ctx), true);
			const rest = { why: "", detail: "", answer: "", model: "", pause: "" } as const;
			await store.end({ run, state: "done", ...rest, now }, ctx);
		}
	});
	const other = await pi.make({ name: "Other", target: fresh(pi.place) });
	await pi.runNow(other);
	const run = await pi.ended(other);
	assert.deepEqual([run.state, run.why, (await pi.row(other)).paused], ["failed", "limit", "limit"]);
	assert.deepEqual(await pi.sessionsIn(), []);
	const waking = await pi.make({ target: wake(await pi.makeSession("Desk", { model })) });
	await pi.runNow(waking);
	assert.equal((await pi.ended(waking)).state, "done");
	clock.forward(25 * HOUR);
	await pi.runNow(other);
	assert.equal((await pi.ended(other, 2)).state, "done");
});

it("shows a run that asked a person something as waiting, until the answer to it", async () => {
	const ask = `return await tools.pi__things__workspace__ask({ question: "Send it?", choices: ["Yes", "No"] })`;
	await pi.defaults([script(ask), "I asked.", "Sent."]);
	const id = await pi.make({ target: fresh(pi.place) });
	clock.forward(HOUR + MINUTE);
	await pi.look();
	const waiting = await eventually("a question", async () => {
		const [run] = await pi.runs(id);
		return run?.state === "waiting" && run.answer !== "" && run;
	});
	assert.equal(waiting.answer, "I asked.");
	// It holds later runs back, as one at work.
	clock.forward(HOUR);
	await pi.look();
	assert.deepEqual([(await pi.runs(id)).length, (await pi.runs(id))[0]!.skipped], [1, 1]);
	await pi.restart();
	assert.equal((await pi.runs(id))[0]!.state, "waiting");
	await pi.as(pi.owner, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 1 }, ctx);
		await (await ctx.get(Request, { request: rows[0]!.request })).answer!({ answer: { text: "Yes" } }, ctx);
	});
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.answer], ["done", "Sent."]);
});

it("waits behind the work of the session it wakes, and takes no other's answer for its own", async () => {
	const model = await pi.model("Desk", [
		callAnswer("bash", { command: "sleep 2" }),
		"For Ana.",
		"For the automation.",
		"For Ana again.",
	]);
	const session = await pi.makeSession("Desk", { model });
	const id = await pi.make({ target: wake(session) });
	await pi.say(session, "First me");
	await pi.runNow(id);
	await eventually("its task sent", async () => (await pi.runs(id))[0]?.state === "working");
	await assert.rejects(
		pi.onMine(pi.owner, async (mine, ctx) => mine.stop({ automation: id }, ctx)),
		/behind other work/,
	);
	await pi.say(session, "Me again");
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.answer], ["done", "For the automation."]);
});

it("keeps nothing of a session or a person that is gone", async () => {
	const model = await pi.defaults(["All quiet."]);
	const session: SessionId = await pi.makeSession("Desk", { model });
	const own: Owner = { kind: "agent", session };
	const now = Date.now() as never;
	const draft = {
		name: "Own",
		task: TASK,
		when: { kind: "every", minutes: 60 },
		archive: true,
		maker: "" as never,
		request: "",
		now,
	} as const;
	await pi.store((store, ctx) => store.add({ ...draft, owner: own, target: wake(session) as never }, ctx));
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.runNow(id);
	const run = await pi.ended(id);
	assert.equal((await pi.list()).length, 2);
	await pi.archive(session, true);
	await pi.archive(session, false);
	assert.equal((await pi.list()).length, 2, "archiving is not removing");
	await pi.delete(session);
	await pi.delete(run.session!);
	await eventually("its automations gone", async () => (await pi.list()).length === 1);
	await eventually("the run without its session", async () => {
		const row = await pi.store((store, ctx) => store.run({ run: run.run as RunId }, ctx));
		return row?.session === "" && row.answer === "";
	});
});
