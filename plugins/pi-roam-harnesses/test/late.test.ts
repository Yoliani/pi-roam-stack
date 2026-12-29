// A harness that ends its turn while subagents of its own work on, and answers by itself once they are done: Pi's turn stays
// open for that answer, under the rules of any turn, and ends as soon as it can be known that nothing more comes.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { it } from "node:test";
import { type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	agentOf,
	alive,
	answer,
	answers,
	as,
	asked,
	code,
	engines,
	errorsOf,
	eventually,
	file,
	levelTo,
	log,
	mainOf,
	makeSession,
	nextEnd,
	owner,
	questionOf,
	quiet,
	reports,
	restart,
	script,
	send,
	sessionOn,
	spawning,
	startsAt,
	stopMain,
	viewOf,
} from "./engine-pi.ts";

const on = (model: string) => makeSession({ provider: engines, model: ids.model(model), thinking: "off" as const });
const go = (name = "go") => writeFile(file(name), "");
const behind = (more: object = {}, name = "go") => ({
	own: { name: `sub-${name}`, task: "x", behind: true, steps: [{ hold: file(name) }], ...more },
});
const isBusy = async (session: SessionId) =>
	as(owner, async (ctx) => {
		const { conversations } = await agentOf(session, ctx);
		const { rows } = await until(conversations!, () => true, ctx);
		return rows.some(({ run }) => run.kind === "busy");
	});
/** How long it still takes until nothing runs in the session. */
const restsIn = async (session: SessionId) => {
	const from = Date.now();
	await eventually(async () => !(await isBusy(session)));
	return Date.now() - from;
};
const all = async (session: SessionId) => answers(await viewOf(session)).join("\n---\n");
const times = (text: string, part: string) => text.split(part).length - 1;
const prompts = async () => (await log()).filter(({ method }) => method === "session/prompt");
/** As the message box sends it while a turn runs. */
const steer = (session: SessionId, text: string) =>
	as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: [text], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		),
	);

it("brings Claude Code's late answer into the same answer, once, and ends as it says that it is done", async () => {
	await startsAt("claude-code", "bypass");
	const session = await on("claude-code");
	const ends = await nextEnd();
	const late = [
		// It tells its last message again, by its id and by its words alone.
		{ say: "I'll report.", id: "m1" },
		{ say: "I'll rep", id: "m2" },
		{ say: "ort.", id: "m2" },
		{ say: "It found ", id: "m3" },
		{ say: "three files.", id: "m3" },
	];
	const first = {
		tell: { sessionUpdate: "agent_message_chunk", messageId: "m1", content: { type: "text", text: "I'll report." } },
	};
	await send(session, script([behind({ late }), first]));
	await ends();
	await quiet();
	assert.ok(await isBusy(session), "it is still at work");
	await go();
	assert.ok((await restsIn(session)) < 8_000);
	// Before it stands the empty answer that started the subagent.
	assert.equal(answers(await viewOf(session)).join(""), "I'll report.\n\nIt found three files.");
	assert.equal((await prompts()).length, 1);
});

it("waits for each of several, and for one that ends while a later prompt runs", async () => {
	await startsAt("claude-code", "bypass");
	const session = await on("claude-code");
	const ends = await nextEnd();
	await send(
		session,
		script([
			behind({ late: [{ say: "First done." }] }, "one"),
			behind({ late: [{ say: "Second done." }] }, "two"),
			{ say: "Both run." },
		]),
	);
	await ends();
	await go("one");
	await eventually(async () => (await log()).length > 0);
	await quiet();
	assert.ok(await isBusy(session));
	// The second ends in the middle of the next prompt, and is answered only after that one.
	const next = await nextEnd();
	await steer(session, script([{ hold: file("prompt") }, { say: "Prompt answered." }]));
	await eventually(async () => (await prompts()).length === 2);
	await writeFile(file("two"), "");
	await quiet();
	await go("prompt");
	await next();
	await restsIn(session);
	const said = await all(session);
	for (const words of ["Both run.", "First done.", "Second done.", "Prompt answered."])
		assert.equal(times(said, words), 1, said);
});

it("ends OpenCode's after twenty quiet seconds, as it tells no end", async () => {
	await startsAt("opencode", "bypass");
	const session = await on("opencode");
	const ends = await nextEnd();
	await send(session, script([behind({ late: [{ say: "Found it." }] }), { say: "Runs." }]));
	await ends();
	await go();
	const took = await restsIn(session);
	assert.ok(took > 18_000 && took < 27_000, String(took));
	const said = await all(session);
	for (const words of ["Runs.", "Found it."]) assert.equal(times(said, words), 1, said);
});

it("gives what a person writes meanwhile at once, and shows both answers", async () => {
	for (const harness of ["claude-code", "opencode"] as const) {
		await startsAt(harness, "bypass");
		const session = await on(harness);
		const ends = await nextEnd();
		await send(session, script([behind({ late: [{ say: "Late one." }] }, `go-${harness}`), { say: "Runs." }]));
		await ends();
		await quiet();
		const next = await nextEnd();
		const from = Date.now();
		await steer(session, "and you?");
		await next();
		assert.ok(Date.now() - from < 6_000);
		// The subagent wasn't ended for it.
		assert.ok(await isBusy(session));
		await go(`go-${harness}`);
		await restsIn(session);
		const said = await all(session);
		for (const words of ["Runs.", "heard: and you?", "Late one."]) assert.equal(times(said, words), 1, said);
	}
});

it("gives a report of an agent it started at once, also to one that takes nothing in its turn", async () => {
	for (const one of ["opencode", "claude-code"] as const) await startsAt(one, "bypass");
	const session = await on("opencode");
	const ends = await nextEnd();
	const task = script([{ hold: file("helper") }, { say: "helped" }]);
	await send(
		session,
		script([
			{ lead: { name: "delegate", arguments: { name: "helper", task, model: "claude-code" } } },
			behind({}, "never-ends"),
			{ say: "Runs." },
		]),
	);
	await ends();
	await go("helper");
	const from = Date.now();
	await eventually(async () =>
		(await prompts()).some(({ text }) => /Written by another agent, "helper"/.test(text ?? "")),
	);
	assert.ok(Date.now() - from < 10_000);
	assert.ok(await isBusy(session));
	await stopMain(session);
});

it("asks a person what a subagent asks after the harness's turn, and goes on with the answer", async () => {
	for (const harness of ["claude-code", "opencode"] as const) {
		await startsAt(harness, "ask");
		const session = await on(harness);
		const ends = await nextEnd();
		const steps = [{ hold: file(`go-${harness}`) }, { ask: "npm test" }];
		await send(session, script([behind({ steps, late: [{ say: "Tested." }] }), { say: "Runs." }]));
		await ends();
		await go(`go-${harness}`);
		const question = await asked();
		assert.match((await questionOf(question)).title, /sub-go: npm test/);
		await answer(question, "allow");
		await restsIn(session);
		assert.equal(times(await all(session), "Tested."), 1);
	}
});

it("ends at once, and says why, when the chat may do less; at once too with Stop", async () => {
	for (const how of ["less", "stop"] as const) {
		await startsAt("opencode", "bypass");
		const session = await on("opencode");
		const ends = await nextEnd();
		await send(session, script([behind({ late: [{ say: "Never." }] }, "never-ends"), { say: "Runs." }]));
		await ends();
		await quiet();
		const { pid } = (await log()).at(-1)!;
		if (how === "less") await levelTo(session, "ask");
		else await stopMain(session);
		assert.ok((await restsIn(session)) < 6_000, how);
		await eventually(async () => !alive(pid));
		const said = await all(session);
		assert.equal(/OpenCode was closed: a person chose that this chat may do less/.test(said), how === "less", said);
		// It works again with the next message.
		await send(session, "again");
		await eventually(async () => (await all(session)).includes("heard: again"));
		await eventually(async () => !(await isBusy(session)));
	}
});

it("adds no second where no subagent works on after the turn", async () => {
	for (const harness of ["claude-code", "codex", "opencode", "devin", "antigravity"] as const) {
		await startsAt(harness, "bypass");
		const session = await on(harness);
		const ends = await nextEnd();
		await send(session, script([{ own: { name: "inside", task: "x", steps: [{ say: "in" }] } }, { say: "Told." }]));
		await ends();
		const took = await restsIn(session);
		assert.ok(took < 2_500, `${harness} ${took}`);
	}
});

it("goes on after a restart in the middle, and says so when the harness ends by itself", async () => {
	await startsAt("claude-code", "bypass");
	const session = await on("claude-code");
	const ends = await nextEnd();
	await send(session, script([behind({}, "never-ends"), { say: "Runs." }]));
	await ends();
	await quiet();
	await restart();
	await eventually(async () => (await all(session)).includes("resumed"));
	await eventually(async () => !(await isBusy(session)));

	const other = await on("claude-code");
	const again = await nextEnd();
	await send(other, script([behind({}, "never-ends"), { say: "Runs." }]));
	await again();
	process.kill((await log()).at(-1)!.pid, "SIGKILL");
	assert.ok((await restsIn(other)) < 6_000);
	assert.equal(errorsOf(await viewOf(other)).length, 1);
});

it("reports to Pi's agent only with the late answer, also when that one writes to it meanwhile", async () => {
	await startsAt("claude-code", "bypass");
	const task = script([behind({ late: [{ say: "Three files." }] }), { say: "I'll report." }]);
	const session = await sessionOn([
		spawning([{ name: "finder", harness: "claude-code", task }]),
		"Started.",
		code('return await tools.pi__subagents__tools__send({ to: "finder", message: "hurry" });'),
		"Told it.",
		"Heard.",
		"Heard.",
	]);
	const ends = await nextEnd();
	await send(session, "find");
	await ends();
	await quiet();
	const next = await nextEnd();
	await send(session, "tell it to hurry");
	await next();
	await quiet();
	assert.deepEqual(await reports(session), []);
	await go();
	await eventually(async () => (await reports(session)).length > 0);
	await quiet();
	const told = await reports(session);
	assert.equal(told.length, 1, JSON.stringify(told));
	assert.match(told[0]!, /Three files\.$/);
});
