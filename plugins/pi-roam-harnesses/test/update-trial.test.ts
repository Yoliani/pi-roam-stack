// A Pi with the 0.8.0 that was on trial (`fixtures/harnesses-0.8.0-trial.tgz`: no permissions yet, at most three at once,
// and Devin's whole list) is updated: its lists, a chat at a speed, a setting somebody made, and what it does unasked.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessProvider, HarnessProviderV2 } from "../engine/contract.ts";
import { HarnessNow } from "../engine/now.ts";
import {
	agentOf,
	as,
	engines,
	eventually,
	file,
	listing,
	log,
	makeSession,
	offered,
	owner,
	plugin,
	restart,
	root,
	said,
	send,
	t,
} from "./engine-pi.ts";

let now: string;
// A test of its own: each one's Pi starts with the files that are there.
it("has the files of the trial for the next one", async () => {
	now = join(await mkdtemp(join(tmpdir(), "harness-update-")), "now");
	await cp(plugin, now, { recursive: true });
	await rm(plugin, { recursive: true });
	await mkdir(plugin);
	execFileSync("tar", ["-xzf", join(import.meta.dirname, "fixtures/harnesses-0.8.0-trial.tgz"), "-C", plugin]);
	process.env.FAKE_ACP_SPEEDS = "yes";
});
after(async () => {
	delete process.env.FAKE_ACP_SPEEDS;
	await rm(join(now, ".."), { recursive: true, force: true });
});

it("keeps the trial's lists, chats and settings, takes out what Devin's plan lacks, and lets old chats go on asking", async () => {
	const on = (model: string, thinking: "off" | "high") =>
		({ provider: engines, model: ids.model(model), thinking }) as Parameters<typeof makeSession>[0];
	const rows = async () =>
		(await offered(root)).find(({ provider }) => provider === engines)!.models.map(({ model }) => String(model));
	const modes = async () => (await log()).flatMap(({ method, mode }) => (method === "session/prompt" ? [mode] : []));
	// The lists come as the trial's Pi starts.
	listing();
	await restart();
	await eventually(async () => (await rows()).includes("codex/big+fast") && (await rows()).includes("devin/gpt-9"));
	const at = { workspace: root, thing: engines as never };
	await as(owner, async (ctx) => {
		const rules = withTicks(await ctx.get(HarnessProviderV2.contract, at), "rules")!;
		await rules.setAsks({ harness: "opencode", asks: false }, ctx);
		await rules.setAtOnce({ atOnce: 5 }, ctx);
	});
	const chat = await makeSession(on("codex/big+fast", "high"));
	const own = await makeSession(on("opencode", "off"));
	for (const session of [chat, own]) {
		await send(session, "one");
		await said(session, "heard: one");
	}

	await writeFile(file("plan"), "");
	await rm(plugin, { recursive: true });
	await cp(now, plugin, { recursive: true });
	const { steps } = await t.apply(context);
	for (const host of steps.flatMap((step) => step.hosts))
		assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);

	// Devin's list is read anew at once; the others stand.
	await eventually(async () => !(await rows()).includes("devin/gpt-9"));
	const after = await rows();
	for (const model of ["codex/big+fast", "claude-code/quick+fast", "devin/swe-1-6-slow", "devin/swe-2-flash-medium"])
		assert.ok(after.includes(model), model);
	for (const session of [chat, own]) {
		await send(session, "two");
		await said(session, "heard: two");
	}
	assert.deepEqual((await modes()).slice(-2), ["read-only", "auto"], "each as it was");
	const fresh = await makeSession(on("codex", "off"));
	await send(fresh, "new");
	await said(fresh, "heard: new");
	assert.equal((await modes()).at(-1), "agent-full-access");
	const settings = await as(
		owner,
		async (ctx) => withTicks(await ctx.get(HarnessProvider.contract, at), "look")!.settings.value,
	);
	assert.deepEqual(settings, { levels: [{ harness: "opencode", level: "own" }], atOnce: 5, leads: true });
	const told = await as(owner, async (ctx) => {
		const { main } = await agentOf(chat, ctx);
		const conversation = (await until(main, (key) => key !== null, ctx))!;
		const held = withTicks(await ctx.get(HarnessNow, { session: chat, conversation }), "read")!;
		return until(held.now, ({ permission }) => permission.is !== "", within("what it told", ctx));
	});
	assert.deepEqual([told.permission.asked, told.runs.speed], ["ask", "fast"]);
	assert.deepEqual(t.errors, []);
});
