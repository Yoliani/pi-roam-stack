// A Pi with 0.6.0 (`fixtures/harnesses-0.6.0.tgz`, its files as released) is updated: its settings, a question asked, its
// chats and the older conversations stay, and Devin is there. Pi refuses a stored schema that changed under its version.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import {
	admin,
	arr,
	bool,
	BACKGROUND_CONTEXT as context,
	int,
	method,
	obj,
	oneOf,
	Request,
	viewer,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ConversationKind } from "../contract.ts";
import { HarnessProvider } from "../engine/contract.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";
import {
	answers,
	as,
	asked,
	asServer,
	engines,
	eventually,
	folder,
	home,
	makeSession,
	offered,
	owner,
	plugin,
	questionOf,
	restart,
	root,
	said,
	script,
	send,
	t,
	viewOf,
} from "./engine-pi.ts";

/** The provider as 0.6.0 had it: its settings name one of four. */
const Four = oneOf("claude-code", "codex", "opencode", "antigravity");
const OldProvider = harnessesPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	state: { settings: obj({ unasked: arr(Four), atOnce: int({ min: 1, max: 20 }) }) },
	methods: {
		setAsks: method(obj({ harness: Four, asks: bool() })),
		setAtOnce: method(obj({ atOnce: int({ min: 1, max: 20 }) })),
	},
	ticks: {
		look: { label: messages.message("tickLook"), for: "people", gives: ["settings"], atLeast: viewer },
		rules: {
			label: messages.message("tickRules"),
			for: "people",
			gives: ["look", "setAsks", "setAtOnce"],
			atLeast: admin,
		},
	},
	input: obj({}),
});

let now: string;
// A test of its own: each one's Pi starts with the files that are there.
it("has the files of 0.6.0 for the next one", async () => {
	now = join(await mkdtemp(join(tmpdir(), "harness-update-")), "now");
	await cp(plugin, now, { recursive: true });
	await rm(plugin, { recursive: true });
	await mkdir(plugin);
	execFileSync("tar", ["-xzf", join(import.meta.dirname, "fixtures/harnesses-0.6.0.tgz"), "-C", plugin]);
});
after(() => rm(join(now, ".."), { recursive: true, force: true }));

it("keeps settings, chats, questions and the older conversations of 0.6.0, and offers Devin", async () => {
	const at = { workspace: root, thing: engines as never };
	await as(owner, async (ctx) => {
		const rules = withTicks(await ctx.get(OldProvider.contract, at), "rules")!;
		await rules.setAtOnce({ atOnce: 2 }, ctx);
		await rules.setAsks({ harness: "opencode", asks: false }, ctx);
	});
	const codex = { provider: engines, model: ids.model("codex"), thinking: "off" as const };
	const chat = await makeSession(codex);
	await send(chat, "one");
	await said(chat, "heard: one");
	const side = await asServer(async (ctx) => {
		const input = { harness: "codex", folder } as const;
		const made = { workspace: home, name: "Side", input, by: { kind: "person", person: owner.person } as const };
		return (await makeThing(await ctx.get(Things, {}), ConversationKind, made, ctx)).thing;
	});
	const sideOf = <T>(use: (held: never, ctx: never) => Promise<T>) =>
		as(owner, async (ctx) =>
			use((await ctx.get(ConversationKind.contract, { workspace: home, thing: side })) as never, ctx as never),
		);
	type Side = { conversation: { value: { entries: { text?: string }[] } } };
	const saidThere = () =>
		sideOf(async (held) =>
			(withTicks(held, "read") as unknown as Side).conversation.value.entries.map((e) => e.text),
		);
	await sideOf((held, ctx) =>
		(withTicks(held, "write") as unknown as { prompt(a: object, c: unknown): Promise<unknown> }).prompt(
			{ text: "beside" },
			ctx,
		),
	);
	await eventually(async () => (await saidThere()).includes("heard: beside"));
	const asking = await makeSession(codex);
	await send(asking, script([{ ask: "npm test" }]));
	const question = await asked();

	await rm(plugin, { recursive: true });
	await cp(now, plugin, { recursive: true });
	const { steps } = await t.apply(context);
	for (const host of steps.flatMap((step) => step.hosts))
		assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);

	const settings = () =>
		as(owner, async (ctx) => {
			const held = withTicks(await ctx.get(HarnessProvider.contract, at), "rules")!;
			return { held, value: held.settings.value, ctx };
		});
	assert.deepEqual((await settings()).value, {
		levels: [{ harness: "opencode", level: "own" }],
		atOnce: 2,
		leads: true,
	});
	// The question asked before reads as it was, whatever became of it.
	assert.equal((await questionOf(question)).title, "npm test");
	assert.ok(await as(owner, async (ctx) => (await ctx.get(Request, { request: question })) !== undefined));
	await send(chat, "two");
	await said(chat, "heard: two");
	await as(owner, async (ctx) => {
		const rules = withTicks(await ctx.get(HarnessProvider.contract, at), "rules")!;
		await rules.setAsks({ harness: "devin", asks: false }, ctx);
	});
	await restart();
	const own = ["opencode", "devin"].map((harness) => ({ harness, level: "own" }));
	assert.deepEqual((await settings()).value, { levels: own, atOnce: 2, leads: true });
	assert.deepEqual(await saidThere(), ["beside", "heard: beside"]);
	assert.deepEqual(answers(await viewOf(chat)), ["heard: one", "heard: two"]);
	const names = (await offered(root)).flatMap(({ models }) => models.map(({ model }) => String(model)));
	assert.ok(names.includes("devin"));
	assert.deepEqual(t.errors, []);
});
