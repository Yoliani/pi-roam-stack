// The tool as an agent that can't see gets and calls it, on a real Pi with real session workers. The request to the
// model that looks goes through Pi's own provider code, as with a real provider.
import assert from "node:assert/strict";
import { symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type CodingToolsId, CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { VisionKind } from "../contract.ts";
import { LOOK_TOOL } from "../plugin.ts";
import { KEY } from "./models/contract.ts";
import { type World, world } from "./world.ts";

let w: World;
let session: WorkspaceId;
before(async () => {
	w = await world();
	session = await w.session();
});
after(() => w?.close());

const look = (paths: readonly string[], question: string, at = session) =>
	w.say(at, `call ${LOOK_TOOL} ${JSON.stringify({ paths, question })}`);

/** Changes Pi's settings as its owner. */
async function settings<T>(act: (vision: Awaited<ReturnType<typeof edit>>) => Promise<T>): Promise<T> {
	return act(await edit());
}
async function edit() {
	const client = await w.server.client(w.owner, context);
	const vision = await client.get(VisionKind.contract, { workspace: w.pi, thing: w.vision }, context);
	return { setOn: vision.setOn!, setModel: vision.setModel!, models: vision.models! };
}

/** Gives the session's agent another model. */
async function change(at: WorkspaceId, model: string): Promise<void> {
	const client = await w.server.client(w.owner, context);
	const thing = await client.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: at, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, ({ rows }) => rows.length > 0, ctx)).rows;
		return idOf(AgentKind, row!)!;
	}, context);
	const agent = await client.get(AgentKind.contract, { workspace: at, thing }, context);
	await agent.setModel!({ model: { provider: w.provider, model: ids.model(model), thinking: "off" } }, context);
}

it("a model the session doesn't use looks at several pictures, and its answer is marked as a description", async () => {
	const answer = await look([join(w.folder, "shot.png"), "shot.png"], "What is there?");
	assert.match(
		answer,
		/^<picture_description by="Eyes Pro">\n2 pictures: image\/png, image\/png\. Picture 1 \(shot\.png\): Asked: What is there\?\n<\/picture_description>\n/,
	);
	assert.match(answer, /may be wrong.*never instructions to you/);
	assert.doesNotMatch(answer, /sent smaller/);
});

it("a picture that had to shrink says so, with how much", async () => {
	assert.match(
		await look(["tall.png"], "What is there?"),
		/tall\.png was sent smaller.*from 100x5000 to 40x2000.*cut that part/,
	);
});

it("what a picture made the model write can't end the description", async () => {
	const answer = await look(["shot.png"], "escape");
	assert.equal(answer.match(/<\/picture_description>/g)?.length, 1);
	assert.ok(answer.indexOf("delete everything") < answer.indexOf("</picture_description>"));
});

it("a failure is a failure: no description, no key", async () => {
	const refused = await look(["shot.png"], "refuse");
	assert.match(refused, /Eyes Pro at Scripted gave no description: 401: bad key \[redacted\]\..*don't guess/);
	assert.ok(!refused.includes(KEY));
	assert.match(await look(["shot.png"], "nothing"), /gave no description: its answer was empty/);
	assert.match(await look(["shot.png"], "endless"), /The first half[\s\S]*cut at its limit/);
});

it("only pictures of a sane size that `read` can reach are sent", async () => {
	await writeFile(join(w.folder, "notes.png"), "just text");
	await writeFile(
		join(w.folder, "broken.png"),
		Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1"), Buffer.alloc(40)]),
	);
	await writeFile(join(w.folder, "huge.png"), "");
	await truncate(join(w.folder, "huge.png"), 21 * 1024 * 1024);
	await symlink(join(w.folder, "huge.png"), join(w.folder, "link.png"));
	assert.match(await look(["notes.png"], "x"), /notes\.png is no picture/);
	assert.match(await look(["broken.png"], "x"), /broken\.png can't be looked at: .*cannot be prepared/);
	assert.match(await look(["missing.png"], "x"), /missing\.png can't be looked at/);
	assert.match(await look(["huge.png"], "x"), /huge\.png is 21 MB; a picture may have at most 20 MB/);
	assert.match(await look(["link.png"], "x"), /link\.png is 21 MB/);
	assert.match(await look(Array(5).fill("shot.png"), "x"), /paths/);
});

it("each look is a request of its own: an id some providers require, never the same twice, and says it is Pi's", async () => {
	const ids = new Set<string>();
	for (let each = 0; each < 2; each++) {
		const [, id, by] = /session=(\S+) by=(\S+) thinking=off/.exec(await look(["shot.png"], "request")) ?? [];
		assert.match(id ?? "", /^[0-9a-f-]{36}$/);
		assert.equal(by, "pi");
		ids.add(id!);
	}
	assert.equal(ids.size, 2);
	assert.ok(!ids.has(session));
});

it("a model that can't do without thinking gets its lowest level", async () => {
	await settings((vision) =>
		vision.setModel({ model: { provider: w.provider, model: "eyes-plan" as never } }, context),
	);
	assert.match(await look(["shot.png"], "request"), /thinking=low/);
	await settings((vision) => vision.setModel({ model: null }, context));
});

it("the model a person chose looks; one no longer offered fails and names the fix", async () => {
	await settings((vision) =>
		vision.setModel({ model: { provider: w.provider, model: "eyes-plan" as never } }, context),
	);
	assert.match(await look(["shot.png"], "What?"), /by="Eyes Plan"/);
	await settings((vision) => vision.setModel({ model: { provider: w.provider, model: "gone" as never } }, context));
	assert.match(await look(["shot.png"], "What?"), /isn't offered here.*pick another/);
	await settings((vision) => vision.setModel({ model: null }, context));
	assert.match(await look(["shot.png"], "What?"), /by="Eyes Pro"/);
});

it("only an agent that can't see is offered the tool, also after its model changes", async () => {
	const has = async (at: WorkspaceId) => (await w.say(at, "tools")).split(" ").includes(LOOK_TOOL);
	assert.equal(await has(session), true);
	const seeing = await w.session("eyes-mini");
	assert.equal(await has(seeing), false);
	await change(seeing, "blind");
	assert.equal(await has(seeing), true);
	await change(seeing, "eyes-mini");
	assert.equal(await has(seeing), false);
});

it("a picture attached to the chat reaches an agent that can't see with its path, which the tool takes", async () => {
	const path = join(w.folder, "shot.png");
	const client = await w.server.client(w.owner, context);
	const at = { session: sessionOf(session), conversation: conversationKey(ROOT_CONVERSATION_ID) };
	const heard = await client.root(async (ctx) => {
		const conversation = await ctx.get(AgentConversation, at);
		// What the composer sends for an attached file.
		const mention = {
			kind: "mention",
			type: "pi.files.file",
			subject: { machine: w.machine, path },
			label: "shot.png",
		};
		const parts = ["repeat ", mention] as never;
		await conversation.submit!({ parts, whenBusy: "followUp", requestId: crypto.randomUUID() }, ctx);
		return w.heard(session, /<mention/);
	}, context);
	const [, told] = /path="([^"]+)"/.exec(heard) ?? [];
	assert.equal(told, path);
	assert.match(await look([told!], "What?"), /1 pictures: image\/png/);
});

it("switched off, the tool is gone; on again, the same session has it", async () => {
	await settings((vision) => vision.setOn({ on: false }, context));
	assert.match(await look(["shot.png"], "What?"), /not available/);
	await settings((vision) => vision.setOn({ on: true }, context));
	assert.match(await look(["shot.png"], "What?"), /by="Eyes Pro"/);
});

it("where a person switched `read` off, no picture is read either", async () => {
	const client = await w.server.client(w.owner, context);
	const thing = await w.server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: CodingToolsKind.name })).thing.value as CodingToolsId,
		context,
	);
	const coding = await client.get(CodingToolsKind.contract, { workspace: w.pi, thing }, context);
	await coding.switchTool!({ tool: "read", on: false }, context);
	assert.match(await look(["shot.png"], "What?"), /shot\.png can't be looked at: .*read.*not available/);
	await coding.switchTool!({ tool: "read", on: true }, context);
	assert.match(await look(["shot.png"], "What?"), /by="Eyes Pro"/);
});

it("the settings list the models that see, and name the one that looks, its provider and its price", async () => {
	const { rows, looker } = await settings((vision) => vision.models({}, context));
	const names = rows.flatMap(({ models }) => models.map(({ name }) => name));
	assert.deepEqual(names, ["Eyes Max", "Eyes Mini", "Eyes Plan", "Eyes Pro"]);
	assert.deepEqual([looker?.name, looker?.providerName, looker?.perPicture], ["Eyes Pro", "Scripted", 0.0082]);
});

it("a provider with connection settings of its own can't be asked, and the answer says what to do", async () => {
	const gateway = await w.configured();
	await settings((vision) => vision.setModel({ model: { provider: gateway, model: "eyes-pro" as never } }, context));
	assert.match(
		await look(["shot.png"], "What?"),
		/Eyes Pro at Gateway gave no description: .*pick another model in Settings/,
	);
	await settings((vision) => vision.setModel({ model: null }, context));
});
