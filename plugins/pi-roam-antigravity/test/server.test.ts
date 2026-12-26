// The conversation kind on the server: who gets what, and that nobody drives `agy` without This device.
import assert from "node:assert/strict";
import { homedir, tmpdir } from "node:os";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ConversationKind } from "../contract.ts";
import { antigravityPlugin } from "../plugin.ts";
import { Runs } from "../runs.ts";
import antigravityServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ConversationKind>;
beforeEach(async () => {
	process.env.PI_ANTIGRAVITY_COMMAND = fileURLToPath(new URL("fake-agy.mjs", import.meta.url));
	k = await kindServer(
		{ name: antigravityPlugin.name, root: ROOT, server: antigravityServer },
		ConversationKind,
		context,
	);
});
afterEach(async () => {
	delete process.env.PI_ANTIGRAVITY_COMMAND;
	await k.close();
});

/** A conversation `person` makes in the Pi, in `folder`. */
const made = (person: Awaited<ReturnType<typeof k.person>>, folder: string) =>
	k.host.root(
		async (ctx) => {
			const pi = await ctx.get(Workspace, { workspace: k.pi });
			await until(pi.state, () => pi.makeThing !== undefined, within("Make in Pi", ctx));
			const thing = { kind: ConversationKind.name, name: "Test", input: { folder } };
			return (await pi.makeThing!(thing, ctx)).thing;
		},
		context,
		{ principal: person },
	);

it("starts idle in its folder, and refuses a prompt where This device can't be used", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, tmpdir());
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		await until(ref.conversation!, (now) => now.folder === tmpdir() && now.status === "idle", within("it", ctx));
		// This host has no This device: the check refuses before anything runs.
		await assert.rejects(ref.prompt!({ text: "hi" }, ctx), /This device/);
		assert.deepEqual(ref.conversation!.value.entries, []);
	});
});

it("refuses a folder that is no full path", async () => {
	const ann = await k.person("Ann");
	await assert.rejects(made(ann, "somewhere"), /full path/);
});

it("takes a folder in the home folder as ~/…", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, "~/project");
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		await until(ref.conversation!, (now) => now.folder === `${homedir()}/project`, within("it", ctx));
	});
	await assert.rejects(made(ann, "~bob/project"), /full path/);
});

it("lets a Viewer read, not send or approve", async () => {
	const ann = await k.person("Ann");
	const bob = await k.person("Bob");
	const thing = await made(ann, tmpdir());
	await k.role(k.pi, thing as never, { kind: "person", person: bob.person }, "viewer");
	await k.holding(bob, k.pi, thing as never, async (ref) => {
		assert.deepEqual([ref.prompt, ref.answer, ref.configure], [undefined, undefined, undefined]);
	});
});

it("never shows a turn that just started as ended", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, tmpdir());
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		// Past the device check (this host has none): the server's own object.
		await k.host.root(async (root) => {
			await (await root.get(Runs, {})).prompt({ conversation: thing as never, text: "hang" }, root);
		}, context);
		const now = await until(ref.conversation!, ({ turn }) => turn === 1, within("the turn", ctx));
		assert.notEqual(now.status, "idle");
	});
});
