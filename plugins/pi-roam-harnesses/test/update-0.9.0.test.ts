// A Pi with 0.9.0 (`fixtures/harnesses-0.9.0.tgz`, its files as released) is updated: a harness that led there goes on with
// the one it had started, may start agents of Pi's from then on, and still not write to one Pi's agent had started.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessOwn } from "../engine/own.ts";
import {
	agentOf,
	answers,
	as,
	code,
	eventually,
	file,
	goOnWith,
	home,
	owner,
	plugin,
	reports,
	script,
	send,
	sessionOn,
	startsAt,
	t,
	viewOf,
} from "./engine-pi.ts";

let now: string;
// A test of its own: each one's Pi starts with the files that are there.
it("has the files of 0.9.0 for the next one", async () => {
	now = join(await mkdtemp(join(tmpdir(), "harness-update-")), "now");
	await cp(plugin, now, { recursive: true });
	await rm(plugin, { recursive: true });
	await mkdir(plugin);
	execFileSync("tar", ["-xzf", join(import.meta.dirname, "fixtures/harnesses-0.9.0.tgz"), "-C", plugin]);
	process.env.FAKE_ACP_STEERS = "yes";
});
after(async () => {
	delete process.env.FAKE_ACP_STEERS;
	await rm(join(now, ".."), { recursive: true, force: true });
});

it("goes on leading after the update, and starts agents of Pi's from then on", async () => {
	for (const one of ["codex", "claude-code"] as const) await startsAt(one, "bypass");
	const call = (name: string, args: object = {}) => ({ lead: { name, arguments: args } });
	const session = await sessionOn([
		code('return await tools.pi__subagents__tools__spawn({ name: "theirs", task: "x" });'),
		"Done.",
		"Heard.",
	]);
	await send(session, "go");
	await eventually(async () => (await reports(session)).length === 1);
	await goOnWith(session, "codex");
	await send(session, script([call("delegate", { name: "old", task: "x", model: "claude-code" }), { say: "Led." }]));
	await eventually(async () => (await reports(session)).length === 2);

	await rm(plugin, { recursive: true });
	await cp(now, plugin, { recursive: true });
	const { steps } = await t.apply(context);
	for (const host of steps.flatMap((step) => step.hosts))
		assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);

	const provider = await testModelProvider(
		t,
		{ workspace: home, by: owner, name: "Other", script: ["Pi was here."] },
		context,
	);
	await send(
		session,
		script([
			call("children"),
			call("message", { name: "old", text: "again" }),
			call("message", { name: "theirs", text: "again" }),
			call("delegate", { name: "new", task: "x", model: `pi/${provider.slice(-8)}/faux-1` }),
			{ own: { name: "its own", task: "x", steps: [{ say: "Mine." }] } },
			{ say: "Led again." },
		]),
	);
	await eventually(async () => answers(await viewOf(session)).some((one) => one.includes("Led again.")));
	await eventually(async () => (await reports(session)).some((one) => one === "new answered: Pi was here."));
	const led = (await readFile(file("log"), "utf8"))
		.split("\n")
		.filter((line) => line.includes('"led"'))
		.map((line) => JSON.parse(line) as { isError: boolean; words: string })
		.slice(1);
	assert.deepEqual(
		led.map(({ isError }) => isError),
		[false, false, true, false],
	);
	// Its own subagents are listed from then on.
	const conversation = await as(owner, async (ctx) =>
		until((await agentOf(session, ctx)).main, (key) => key !== null, ctx),
	);
	await as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(HarnessOwn, { session, conversation: conversation! }), "read")!;
		await until(
			held.agents,
			(now) => now.some(({ name, state }) => name === "its own" && state === "done"),
			within("it", ctx),
		);
	});
	assert.match(led[0]!.words, /old/);
	assert.doesNotMatch(led[0]!.words, /theirs/);
	assert.deepEqual(t.errors, []);
});
