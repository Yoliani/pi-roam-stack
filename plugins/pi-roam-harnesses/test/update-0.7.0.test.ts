// A Pi with 0.7.0 (`fixtures/harnesses-0.7.0.tgz`, its files as released) is updated: what it learned of the harnesses'
// models, a chat on one of them, a choice whose id has its effort, and what each harness told of itself.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessProvider } from "../engine/contract.ts";
import { HarnessNow } from "../engine/now.ts";
import {
	agentOf,
	answers,
	as,
	engines,
	eventually,
	log,
	makeSession,
	offered,
	owner,
	plugin,
	root,
	said,
	send,
	t,
	viewOf,
} from "./engine-pi.ts";

let now: string;
// A test of its own: each one's Pi starts with the files that are there.
it("has the files of 0.7.0 for the next one", async () => {
	now = join(await mkdtemp(join(tmpdir(), "harness-update-")), "now");
	await cp(plugin, now, { recursive: true });
	await rm(plugin, { recursive: true });
	await mkdir(plugin);
	execFileSync("tar", ["-xzf", join(import.meta.dirname, "fixtures/harnesses-0.7.0.tgz"), "-C", plugin]);
	process.env.FAKE_ACP_DEVIN = "yes";
});
after(async () => {
	delete process.env.FAKE_ACP_DEVIN;
	await rm(join(now, ".."), { recursive: true, force: true });
});

it("keeps the models 0.7.0 learned, its chats and its choices, and joins those that are one model", async () => {
	const on = (model: string, thinking: "off" | "medium" | "high") =>
		({ provider: engines, model: ids.model(model), thinking }) as Parameters<typeof makeSession>[0];
	const rows = async () =>
		(await offered(root)).find(({ provider }) => provider === engines)!.models.map(({ model }) => String(model));
	const sets = async () =>
		(await log()).flatMap(({ set }) => (set === undefined || set.startsWith("mode=") ? [] : [set]));
	for (const harness of ["codex", "devin"]) {
		const first = await makeSession(on(harness, "off"));
		await send(first, "learn");
		await said(first, "heard: learn");
	}
	await eventually(async () => (await rows()).includes("devin/gpt-9-high") && (await rows()).includes("codex/big"));
	const chat = await makeSession(on("codex/big", "high"));
	const whole = await makeSession(on("devin/gpt-9-high", "medium"));
	for (const session of [chat, whole]) {
		await send(session, "one");
		await said(session, "heard: one");
	}
	assert.equal((await sets()).at(-1), "model=gpt-9-high");

	await rm(plugin, { recursive: true });
	await cp(now, plugin, { recursive: true });
	const { steps } = await t.apply(context);
	for (const host of steps.flatMap((step) => step.hosts))
		assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);

	const after = await rows();
	for (const model of ["codex/big", "codex/small", "devin/gpt-9", "devin/gpt-9+fast", "devin/gpt-9-high"])
		assert.ok(after.includes(model), model);
	// What it told is read as it was, before the harness works again.
	const told = await as(owner, async (ctx) => {
		const { main } = await agentOf(chat, ctx);
		const conversation = (await until(main, (key) => key !== null, ctx))!;
		const held = withTicks(await ctx.get(HarnessNow, { session: chat, conversation }), "read")!;
		return until(held.now, ({ harness }) => harness === "codex", within("what it told", ctx));
	});
	assert.deepEqual([told.mode, told.asked], ["read-only", null]);
	const before = (await sets()).length;
	for (const session of [chat, whole]) {
		await send(session, "two");
		await said(session, "heard: two");
		assert.deepEqual(answers(await viewOf(session)), ["heard: one", "heard: two"]);
	}
	// Each on its model: the id that has its effort is what runs, whatever effort stands beside it.
	assert.deepEqual((await sets()).slice(before), ["model=big", "effort=high", "model=gpt-9-high"]);
	// They go on asking, as they did; a new chat starts as new ones do now, with no limit at once.
	const modes = async () => (await log()).flatMap(({ method, mode }) => (method === "session/prompt" ? [mode] : []));
	assert.deepEqual((await modes()).slice(-2), ["read-only", "accept-edits"]);
	const fresh = await makeSession(on("codex", "off"));
	await send(fresh, "new");
	await said(fresh, "heard: new");
	assert.equal((await modes()).at(-1), "agent-full-access");
	const settings = await as(owner, async (ctx) => {
		const at = { workspace: root, thing: engines as never };
		return withTicks(await ctx.get(HarnessProvider.contract, at), "look")!.settings.value;
	});
	assert.deepEqual(settings, { levels: [], atOnce: 0, leads: true });
	assert.deepEqual(t.errors, []);
});
