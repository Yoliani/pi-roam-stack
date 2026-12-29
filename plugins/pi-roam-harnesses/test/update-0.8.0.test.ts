// A Pi with 0.8.0 (`fixtures/harnesses-0.8.0.tgz`, its files as finished) is updated: its settings and its chats stay as
// they are, and its harnesses may start others from then on, until a person says no.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { HarnessProvider, HarnessProviderV3 } from "../engine/contract.ts";
import {
	answers,
	as,
	engines,
	log,
	makeSession,
	owner,
	plugin,
	restart,
	root,
	said,
	send,
	settingsAs,
	startsAt,
	t,
	viewOf,
} from "./engine-pi.ts";

let now: string;
// A test of its own: each one's Pi starts with the files that are there.
it("has the files of 0.8.0 for the next one", async () => {
	now = join(await mkdtemp(join(tmpdir(), "harness-update-")), "now");
	await cp(plugin, now, { recursive: true });
	await rm(plugin, { recursive: true });
	await mkdir(plugin);
	execFileSync("tar", ["-xzf", join(import.meta.dirname, "fixtures/harnesses-0.8.0.tgz"), "-C", plugin]);
});
after(() => rm(join(now, ".."), { recursive: true, force: true }));

it("keeps the settings and chats of 0.8.0, and lets its harnesses start others", async () => {
	await startsAt("codex", "edits");
	await settingsAs(owner, (held, ctx) => held.rules!.setAtOnce({ atOnce: 4 }, ctx));
	const chat = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	await send(chat, "one");
	await said(chat, "heard: one");
	const at = { workspace: root, thing: engines as never };
	const settings = () =>
		as(owner, async (ctx) => withTicks(await ctx.get(HarnessProvider.contract, at), "look")!.settings.value);
	/** As a page still open over the update has it. */
	const asBefore = () =>
		as(owner, async (ctx) => withTicks(await ctx.get(HarnessProviderV3.contract, at), "look")!.settings.value);
	const before = await asBefore();

	await rm(plugin, { recursive: true });
	await cp(now, plugin, { recursive: true });
	const { steps } = await t.apply(context);
	for (const host of steps.flatMap((step) => step.hosts))
		assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);

	assert.deepEqual(await settings(), { ...before, leads: true });
	assert.equal(before.atOnce, 4);
	assert.deepEqual(await asBefore(), before);
	await as(owner, async (ctx) =>
		withTicks(await ctx.get(HarnessProviderV3.contract, at), "rules")!.setAtOnce({ atOnce: 4 }, ctx),
	);
	await send(chat, "two");
	await said(chat, "heard: two");
	assert.deepEqual(answers(await viewOf(chat)), ["heard: one", "heard: two"]);
	const prompts = (await log()).filter(({ method }) => method === "session/prompt");
	assert.deepEqual(
		prompts.map(({ mode }) => mode),
		["workspace-write", "workspace-write"],
	);
	const servers = ((await log()) as { servers?: unknown[] }[]).flatMap((one) => one.servers?.length ?? []);
	assert.deepEqual(servers, [0, 1]);
	await settingsAs(owner, (held, ctx) => held.leading!.setLeads({ leads: false }, ctx));
	await restart();
	assert.deepEqual(await settings(), { ...before, leads: false });
	assert.deepEqual(t.errors, []);
});
