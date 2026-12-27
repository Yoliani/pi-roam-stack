// Harness conversations (the older way beside a chat) in a whole throwaway Pi: what they show of real harnesses' habits,
// that they end with their session, and how one an agent makes starts.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { type ConversationId, ConversationKind } from "../contract.ts";
import {
	archive,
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
		const watch = await withTicks(await hold(session, thing, ctx), "read")!.conversation.watch(ctx);
		await watch.stop();
		return watch.value;
	});

const ended = (session: SessionId, thing: ConversationId) =>
	eventually(async () => {
		const { status, turn } = await now(session, thing);
		return status === "idle" && turn === 1;
	});

it("shows the output of Codex's commands and of its MCP calls", async () => {
	const session = await plain();
	const thing = await made(session);
	const input = {};
	await prompt(
		session,
		thing,
		script([
			{ tool: { title: "echo hello", input, output: "hello", as: "terminal" } },
			{ tool: { title: "memory: search", input, output: "found", as: "raw" } },
			{ say: "end" },
		]),
	);
	await ended(session, thing);
	const outputs = (await now(session, thing)).entries.flatMap((one) => (one.kind === "tool" ? [one.output] : []));
	assert.deepEqual(outputs, ["hello", "found"]);
});

it("takes nothing the harness says of itself before a turn for its answer", async () => {
	process.env.FAKE_ACP_NOTICE = "Remote control connected";
	try {
		// The harness gets this server's environment: a new one, with the notice.
		await restart();
		const session = await plain();
		const thing = await made(session);
		await prompt(session, thing, script([{ say: "Hello" }]));
		await ended(session, thing);
		const { entries } = await now(session, thing);
		assert.deepEqual(
			entries.flatMap((one) => (one.kind === "agent" ? [one.text] : [])),
			["Hello"],
		);
	} finally {
		delete process.env.FAKE_ACP_NOTICE;
	}
});

it("ends its turn once its session is archived", async () => {
	const session = await plain();
	const thing = await made(session);
	await prompt(session, thing, script([{ hold: file("never") }]));
	await prompted(1);
	await archive(session);
	await eventually(async () => (await log()).some(({ method }) => method === "session/cancel"));
});

it("asks first when an agent made it, and an agent can't make one that would ask nothing", async () => {
	const make = (harness: string) =>
		`const { conversation } = await tools.edgardo__harnesses__conversation__make({ name: "It", harness: "${harness}",
			folder: ${JSON.stringify(folder)} });
		return await tools.edgardo__harnesses__conversation__prompt({ conversation, text: "hello" });`;
	const session = await sessionOn([code(make("claude-code")), "First.", code(make("opencode")), "Second."]);
	await send(session, "Go.");
	await said(session, "First.");
	assert.equal((await log()).find(({ method }) => method === "session/prompt")?.mode, "default");
	await send(session, "And the other.");
	await said(session, "Second.");
	assert.match(JSON.stringify((await viewOf(session)).entries.at(-2)), /wouldn't ask before it acts/);
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);
});
