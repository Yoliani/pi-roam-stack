// SPIKE. What a harness conversation (0.3.1) does not do as a session does, reproduced with the stand-in harness. Each
// case asserts what happens today: once a gap is closed, its case is turned around.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	RequestInbox,
	type SessionId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { type ConversationId, ConversationKind } from "../contract.ts";
import {
	alive,
	as,
	asServer,
	code,
	eventually,
	file,
	folder,
	home,
	log,
	makeSession,
	owner,
	prompted,
	quiet,
	restart,
	said,
	script,
	send,
	sessionOn,
	t,
	viewOf,
} from "./engine-pi.ts";

/** A harness conversation in `session`, as its owner makes one. */
function made(session: SessionId): Promise<ConversationId> {
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { harness: "codex" as const, folder };
		const thing = { workspace: session, name: "Codex", input, by };
		return (await makeThing(await ctx.get(Things, {}), ConversationKind, thing, ctx)).thing as ConversationId;
	});
}

const plain = async () => {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["ok"] }, context);
	return makeSession({ provider, model: ids.model("faux-1"), thinking: "off" });
};

const hold = (session: SessionId, thing: ConversationId, ctx: Ctx<PiRoamPrincipal>) =>
	ctx.get(ConversationKind.contract, { workspace: session, thing });

const prompt = (session: SessionId, thing: ConversationId, text: string) =>
	as(owner, async (ctx) => withTicks(await hold(session, thing, ctx), "write")!.prompt({ text }, ctx));

const now = (session: SessionId, thing: ConversationId) =>
	as(owner, async (ctx) => {
		const read = withTicks(await hold(session, thing, ctx), "read")!;
		const watch = await read.conversation.watch(ctx);
		await watch.stop();
		return watch.value;
	});

const inbox = () => as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));

it("GAP: refuses a message sent while it works", async () => {
	const session = await plain();
	const thing = await made(session);
	await prompt(session, thing, script([{ hold: file("never") }]));
	await prompted(1);
	await assert.rejects(prompt(session, thing, "and the docs"), /under way/);
});

it("GAP: a restart cuts the turn, and nothing goes on by itself", async () => {
	const session = await plain();
	const thing = await made(session);
	await prompt(session, thing, script([{ say: "one" }, { hold: file("never") }]));
	await prompted(1);
	await quiet();
	await quiet();
	await restart();
	await quiet();
	const { status, error } = await now(session, thing);
	assert.equal(status, "idle");
	assert.match(error, /cut off/);
	assert.equal((await log()).filter(({ method }) => method === "session/prompt").length, 1);
});

it("GAP: a question it asks reaches nobody's Inbox", async () => {
	const session = await plain();
	const thing = await made(session);
	await prompt(session, thing, script([{ ask: "rm -rf build" }]));
	await eventually(async () => (await now(session, thing)).status === "waiting");
	await quiet();
	assert.equal(await inbox(), 0);
});

it("GAP: goes on in an archived session", async () => {
	const session = await plain();
	const thing = await made(session);
	await prompt(session, thing, script([{ hold: file("never") }]));
	await prompted(1);
	await as(owner, async (ctx) =>
		(await ctx.get(Workspace, { workspace: home })).archiveWorkspace!({ workspace: session, archived: true }, ctx),
	);
	await quiet();
	assert.ok(alive((await log())[0]!.pid));
	assert.ok(!(await log()).some(({ method }) => method === "session/cancel"));
});

it("GAP: tells the agent that prompted it nothing when it is done", async () => {
	const session = await sessionOn([
		code(`const { conversation } = await tools.edgardo__harnesses__conversation__make({ name: "Codex", harness: "codex",
				folder: ${JSON.stringify(folder)} });
			return await tools.edgardo__harnesses__conversation__prompt({ conversation, text: "hello", waitMs: 0 });`),
		"Handed over.",
		"Heard back.",
	]);
	await send(session, "Go.");
	await said(session, "Handed over.");
	await prompted(1);
	await quiet();
	await quiet();
	const { entries } = await viewOf(session);
	assert.equal(entries.filter(({ kind }) => kind === "pi.assistant").length, 2);
});

it("GAP: an agent's read that waits comes back at once while a person is asked, so it can only poll", async () => {
	const session = await sessionOn([
		code(`const { conversation } = await tools.edgardo__harnesses__conversation__make({ name: "Codex", harness: "codex",
				folder: ${JSON.stringify(folder)} });
			await tools.edgardo__harnesses__conversation__prompt({ conversation, text: ${JSON.stringify(script([{ ask: "ls" }]))} });
			const from = Date.now();
			const { status } = await tools.edgardo__harnesses__conversation__read({ conversation, waitMs: 20000 });
			return status + " " + (Date.now() - from < 5000);`),
		"Read.",
	]);
	await send(session, "Go.");
	await said(session, "Read.");
	assert.match(JSON.stringify((await viewOf(session)).entries.at(-2)), /waiting true/);
});

it("GAP: loses the output of Codex's commands and of its MCP calls", async () => {
	const session = await plain();
	const thing = await made(session);
	const input = {};
	const calls = [
		{ tool: { title: "echo hello", input, output: "hello", as: "terminal" } },
		{ tool: { title: "memory: search", input, output: "found", as: "raw" } },
	];
	await prompt(session, thing, script([...calls, { say: "end" }]));
	await eventually(async () => (await now(session, thing)).entries.at(-1)?.kind === "agent");
	const outputs = (await now(session, thing)).entries.flatMap((one) => (one.kind === "tool" ? [one.output] : []));
	assert.deepEqual(outputs, ["", ""]);
});

it("GAP: takes what the harness says of itself before a turn for its answer", async () => {
	process.env.FAKE_ACP_NOTICE = "Remote control connected";
	try {
		// The harness gets this server's environment: a new one, with the notice.
		await restart();
		const session = await plain();
		const thing = await made(session);
		await prompt(session, thing, script([{ say: "Hello" }]));
		await eventually(
			async () => (await now(session, thing)).status === "idle" && (await now(session, thing)).turn === 1,
		);
		const { entries } = await now(session, thing);
		assert.deepEqual(
			entries.flatMap((one) => (one.kind === "agent" ? [one.text] : [])),
			["Remote control connectedHello"],
		);
	} finally {
		delete process.env.FAKE_ACP_NOTICE;
	}
});
