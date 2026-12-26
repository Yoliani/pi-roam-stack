// The conversation kind on the server: who gets what, and that nobody drives a harness without This device.
import assert from "node:assert/strict";
import { homedir, tmpdir } from "node:os";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetHost,
	type PiRoamPrincipal,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ConversationKind } from "../contract.ts";
import { commandVariable, HARNESS_IDS } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { Runs } from "../runs.ts";
import harnessesServer from "../server.ts";
import { ConversationStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The environments plugin's registry the running conversations read: no machine is reached in these tests. */
const machines = defineFacet((host: FacetHost<PiRoamPrincipal>) => {
	host.serve(MachineConnections, {
		compose: () => ({ reach: async () => undefined, status: () => "ready" as const }),
	});
});

let k: KindServer<typeof ConversationKind>;
beforeEach(async () => {
	for (const id of HARNESS_IDS)
		process.env[commandVariable(id)] = fileURLToPath(new URL("fake-acp.mjs", import.meta.url));
	k = await kindServer(
		{ name: harnessesPlugin.name, root: ROOT, server: harnessesServer },
		ConversationKind,
		context,
		[{ name: "machines", facet: machines }],
	);
});
afterEach(async () => {
	for (const id of HARNESS_IDS) delete process.env[commandVariable(id)];
	await k.close();
});

/** A conversation `person` makes in the Pi, in `folder`. */
const made = (person: Awaited<ReturnType<typeof k.person>>, folder: string, harness = "codex", machine?: string) =>
	k.host.root(
		async (ctx) => {
			const pi = await ctx.get(Workspace, { workspace: k.pi });
			await until(pi.state, () => pi.makeThing !== undefined, within("Make in Pi", ctx));
			const thing = {
				kind: ConversationKind.name,
				name: "Test",
				input: { harness, folder, ...(machine === undefined ? {} : { machine }) },
			};
			return (await pi.makeThing!(thing, ctx)).thing;
		},
		context,
		{ principal: person },
	);

it("starts idle in its folder, and refuses a prompt where This device can't be used", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, tmpdir());
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		await until(
			ref.conversation!,
			(now) => now.harness === "codex" && now.folder === tmpdir() && now.status === "idle",
			within("it", ctx),
		);
		// This host has no This device: the check refuses before anything runs.
		await assert.rejects(ref.prompt!({ text: "hi" }, ctx), /This device/);
		assert.deepEqual(ref.conversation!.value.entries, []);
	});
});

it("refuses a folder that is no full path, and a harness it doesn't know", async () => {
	const ann = await k.person("Ann");
	await assert.rejects(made(ann, "somewhere"), /full path/);
	await assert.rejects(made(ann, tmpdir(), "vim"));
});

it("takes a folder in the home folder as ~/…", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, "~/project");
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		await until(ref.conversation!, (now) => now.folder === `${homedir()}/project`, within("it", ctx));
	});
	// On another machine `~` is that machine's home, known once the harness starts there.
	const elsewhere = await made(ann, "~/project", "codex", "elsewhere");
	await k.holding(ann, k.pi, elsewhere as never, async (ref, ctx) => {
		await until(ref.conversation!, (now) => now.folder === "~/project", within("it", ctx));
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
			await (await root.get(Runs, {})).prompt({ conversation: thing as never, workspace: k.pi, text: "hang" }, root);
		}, context);
		const now = await until(ref.conversation!, ({ turn }) => turn === 1, within("the turn", ctx));
		assert.notEqual(now.status, "idle");
	});
});

it("starts OpenCode on its default model unless the maker names one", async () => {
	const ann = await k.person("Ann");
	const read = async (thing: string) =>
		k.host.root(async (root) => {
			const store = await root.get(ConversationStore, {});
			return (await store.rows.one.page({ conversation: thing as never }, 1, root)).items[0]?.chosen;
		}, context);
	assert.deepEqual(await read(await made(ann, tmpdir(), "opencode")), { model: "opencode-go/deepseek-v4.1-flash" });
	assert.deepEqual(await read(await made(ann, tmpdir(), "codex")), {});
});

it("keeps the machine it was made on, and refuses who may not use that machine", async () => {
	const ann = await k.person("Ann");
	const thing = await made(ann, "/work", "codex", "elsewhere");
	await k.holding(ann, k.pi, thing as never, async (ref, ctx) => {
		await until(ref.conversation!, (now) => now.machine === "elsewhere", within("it", ctx));
		await assert.rejects(ref.prompt!({ text: "hi" }, ctx), (error: { code?: string }) => error.code === "forbidden");
		assert.deepEqual(ref.conversation!.value.entries, []);
	});
});
