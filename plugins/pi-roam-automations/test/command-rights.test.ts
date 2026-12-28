// Who may have a command run, asked at each run; that agents can't; and a try of one from the form. Real commands on a
// real server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { AgentAutomations, type Command } from "../own.ts";
import { commandWorld, type World } from "./commands-world.ts";
import { eventually, fresh, HOUR, type TestPi, wake } from "./pi.ts";

let pi: World["pi"];
let machine: World["machine"];
let command: World["command"];
let watcher: World["watcher"];
let file: World["file"];
let read: World["read"];
let written: World["written"];
let isGone: World["isGone"];
let change: World["change"];
beforeEach(async () => {
	({ pi, machine, command, watcher, file, read, written, isGone, change } = await commandWorld());
});
afterEach(async () => {
	const errors = [...pi.server().errors];
	await pi.close();
	assert.deepEqual(errors, []);
});

it("runs only while its person may run commands there: asked at each run, and paused with why", async () => {
	const ben = await pi.person("Ben", pi.place);
	const { id } = await watcher(command("echo x >> ran"), undefined, ben);
	const his = () => pi.onMine(ben, async (mine, ctx) => (await mine.list({}, ctx)).automations[0]!);
	const go = async () => {
		await pi.runNow(id, ben);
		return eventually("the end", async () => {
			const { last } = await his();
			return last?.endedAt !== 0 && last;
		});
	};
	assert.equal((await go()).state, "quiet");
	// A Participant writes in the session still, and uses no machine.
	await pi.setRole(ben, pi.place, "participant");
	const run = await go();
	assert.deepEqual([run.state, run.why, (await his()).paused], ["failed", "commandAccess", "commandAccess"]);
	assert.equal(await read("ran"), "x\n", "it was not run");
	const session = await pi.makeSession("Other", {});
	const resume = () => pi.onMine(ben, async (mine, ctx) => mine.resume({ automation: id }, ctx));
	await assert.rejects(resume(), /commandAccess/);
	const more = { target: wake(session), command: command("echo x >> ran") };
	await assert.rejects(pi.make(more, ben), /commandAccess/);
	await assert.rejects(change(id, { command: command("echo y >> ran") }, ben), /commandAccess/);
	await assert.rejects(change(id, { target: wake(session) }, ben), /commandAccess/);
	await assert.rejects(
		pi.onMine(ben, async (mine, ctx) => mine.tryCommand(more, ctx)),
		/commandAccess/,
	);
	await pi.make({ target: wake(session) }, ben);
	await pi.setRole(ben, pi.place, "editor");
	await resume();
	assert.equal((await go()).state, "quiet");
	assert.equal(await read("ran"), "x\nx\n");
});

it("can't be set, proposed or changed by an agent, nor put on what an agent set", async () => {
	const ben = await pi.person("Ben", pi.place);
	const session = await pi.makeSession("Own", {}, pi.place, ben);
	type Ctx = Parameters<Parameters<TestPi["as"]>[1]>[0];
	const agentOf = (ctx: Ctx) => ctx.get(AgentAutomations, {});
	const asAgent = <T>(act: (own: Awaited<ReturnType<typeof agentOf>>, ctx: Ctx) => Promise<T>) =>
		pi.as({ kind: "worker", session }, async (ctx) => act(await agentOf(ctx), ctx));
	const words = { name: "Own", task: "Look", when: { kind: "every", minutes: 60 } as const };
	const what = command("echo x >> ran");
	// Casts: the agents' own types don't have it.
	await assert.rejects(asAgent((own, ctx) => own.schedule({ ...words, command: what } as never, ctx)));
	const { automation } = await asAgent((own, ctx) => own.schedule(words, ctx));
	await assert.rejects(asAgent((own, ctx) => own.change({ automation, command: what } as never, ctx)));
	await assert.rejects(change(automation, { command: what }), /only a person sets a command/);
	await assert.rejects(change(automation, { command: what }, ben), /only a person sets a command/);
	const draft = { ...words, target: fresh(pi.place), archive: true, command: what };
	await assert.rejects(
		pi.onMine(pi.owner, async (mine, ctx) => mine.make({ draft, request: "r1" as never }, ctx)),
		/only a person sets a command/,
	);
	const own = await watcher(command("true"));
	await assert.rejects(asAgent((held, ctx) => held.change({ automation: own.id, task: "Mine now" }, ctx)));
	assert.deepEqual(
		(await pi.list()).filter((row) => row.command !== null).map((row) => row.automation),
		[own.id],
	);
});

it("lets an agent's tools neither set nor propose one", async () => {
	const more = `when: { kind: "every", minutes: 60 }, command: ${JSON.stringify(command("echo x >> ran"))}`;
	const propose = `tools.edgardo__automations__tools__propose({ name: "A", task: "B", place: "${pi.place}", why: "C", ${more} })`;
	const schedule = `tools.edgardo__automations__tools__schedule({ name: "A", task: "B", ${more} })`;
	const code = `return (await Promise.allSettled([${propose}, ${schedule}])).map(({ reason }) => String(reason).split("\\n")[1]);`;
	const model = await pi.model("Tries", [callAnswer("codemode", { code }), "Tried."]);
	const session = await pi.makeSession("Tries", { model });
	await pi.say(session, "Set it");
	const all = await eventually("the answer", async () => {
		const text = await pi.transcript(session);
		return text.includes("Tried.") && text;
	});
	assert.ok(all.split("- command: unknown field").length > 2, "both refused");
	assert.deepEqual(await pi.list(), []);
});

it("goes only with a clock or an interval, and needs its words", async () => {
	const target = fresh(pi.place);
	const day = new Date(Date.now() + 24 * HOUR).toISOString().slice(0, 10);
	const once = { kind: "once", day, time: "12:00", zone: "UTC" } as const;
	await assert.rejects(pi.make({ target, when: once, command: command("true") }), /clock or an interval/);
	const id = await pi.make({ target, command: command("true") });
	await assert.rejects(change(id, { when: once }), /clock or an interval/);
	await change(id, { when: once, command: null });
	assert.equal((await pi.row(id)).command, null);
	for (const bad of [command("  "), command("true", { wakes: "shows" }), command("true", { seconds: 601 })])
		await assert.rejects(pi.make({ target, command: bad }));
	const nowhere = { location: { machine, folder: file("nowhere") } };
	await assert.rejects(pi.make({ target, command: command("true", nowhere) }), /can't be placed/);
});

it("tries a command from the form: its end and what it would do, and nothing is kept", async () => {
	const session = await pi.makeSession("Desk", {});
	const attempt = (what: Command) =>
		pi.onMine(pi.owner, async (mine, ctx) => mine.tryCommand({ target: wake(session), command: what }, ctx));
	const failed = await attempt(command("echo so; exit 2"));
	assert.deepEqual([failed.result?.exit, failed.output, failed.starts, failed.why], [2, "so", true, ""]);
	assert.equal((await attempt(command("true"))).starts, false);
	const [a, b, c] = [
		await attempt(command("echo a", { wakes: "differs" })),
		await attempt(command("echo a", { wakes: "differs" })),
		await attempt(command("echo c", { wakes: "differs" })),
	];
	assert.deepEqual([a.starts, a.print === b.print, a.print === c.print], [null, true, false]);
	const late = await attempt(command("echo $$ > own; sleep 300", { seconds: 1 }));
	assert.deepEqual([late.result?.timedOut, late.starts], [true, true]);
	await isGone(await read("own"));
	const long = attempt(command("echo x > begun; sleep 3"));
	await written("begun");
	await assert.rejects(attempt(command("true")), /tries a command already/);
	await long;
	assert.equal((await attempt(command("true"))).starts, false);
	assert.deepEqual(await pi.list(), []);
	assert.deepEqual(await pi.store((store, ctx) => store.open({}, ctx)), []);
});
