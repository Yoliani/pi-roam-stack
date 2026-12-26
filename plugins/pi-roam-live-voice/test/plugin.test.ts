// The whole plugin as a Pi loads it: its server and worker facets in a real server with a real session worker, held by a
// person as the page holds it. No provider is signed in, so a call goes as far as asking for one.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { VoiceChannel, type VoiceEvent, VoiceSettingsKind, type VoiceStart } from "../contract.ts";
import { audioWorkletPath } from "../plugin.ts";
import { defaultVoiceSettings } from "../settings.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let server: TestServer;
let folder: string;
let ada: PagePerson;
let session: SessionId;

before(async () => {
	// Without its development dependencies: a plugin's folder may not hold Pi's own plugins.
	folder = await mkdtemp(join(tmpdir(), "voice-plugin-"));
	const plugin = join(folder, "voice");
	await cp(ROOT, plugin, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	for (const name of ["ws", "undici", "proxy-from-env"])
		await cp(join(ROOT, "node_modules", name), join(plugin, "node_modules", name), { recursive: true });
	server = await testServer({ plugins: [plugin] }, context);
	ada = await owner(server, context);
	session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = { kind: "person", person: ada.person } as const;
		const place = { workspace: pi, name: "Shop", input: {}, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, place, ctx)).workspace);
	}, context);
});
after(async () => {
	await server?.close(context);
	if (folder) await rm(folder, { recursive: true, force: true });
});

const as = async <T>(who: PagePerson, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	(await server.client(who, context)).root(act, context);

/** A fresh channel on the session's main conversation. */
async function channel(ctx: Ctx<PiRoamPrincipal>, call: string) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const { rows } = await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx));
	const [row] = rows;
	const agent = await ctx.get(AgentKind.contract, {
		workspace: session,
		thing: (row && idOf(AgentKind, row)) as never,
	});
	const main = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
	assert.ok(main);
	return ctx.get(VoiceChannel, { session, conversation: main, call });
}
/** The error a start ends with. */
async function failure(ctx: Ctx<PiRoamPrincipal>, call: string, request: VoiceStart) {
	const send = withTicks(await channel(ctx, call), "send");
	assert.ok(send);
	const settings = await until(send.controls, (now) => now !== null, within("the settings", ctx));
	const told = Promise.withResolvers<VoiceEvent>();
	await send.output.on(({ value }) => {
		if (value.type === "error") told.resolve(value);
	}, ctx);
	await send.start(request, ctx);
	return { settings, event: await told.promise };
}

it("reaches the session's worker with the seeded settings, and asks for the sign-in it needs", async () => {
	await as(ada, async (ctx) => {
		const { settings, event } = await failure(ctx, "one", { mode: "dictation" });
		assert.deepEqual(settings, {
			provider: "openai",
			dictationMode: "push",
			openaiModel: "codex-live-1.1",
			manual: false,
		});
		assert.match(event.type === "error" ? event.message : "", /matching OpenAI Codex OAuth login/);
		// The refused one no longer counts as this person's call.
		const next = await failure(ctx, "two", { mode: "call" });
		assert.match(next.event.type === "error" ? next.event.message : "", /Unexpected voice connection type/);
	});
});

it("takes a model provider signed in to the way the settings do, in a session that was open before", async () => {
	const Google = builtInKindOf("google");
	assert.ok(Google);
	await as(ada, async (ctx) => {
		const pi = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), context);
		const list = await ctx.get(ThingsList, { workspace: pi, kind: VoiceSettingsKind.name, from: "" });
		const [row] = (await until(list.list, ({ rows }) => rows.length > 0, within("the settings", ctx))).rows;
		const settings = await ctx.get(VoiceSettingsKind.contract, { workspace: pi, thing: row?.thing as never });
		const { setSettings } = withTicks(settings, "configure") ?? {};
		assert.ok(setSettings);
		await setSettings({ ...defaultVoiceSettings, provider: "gemini" }, ctx);
		const ask = async (call: string) => {
			const held = withTicks(await channel(ctx, call), "send");
			assert.ok(held);
			await until(held.controls, (now) => now?.provider === "gemini", within("the new settings", ctx));
			const { event } = await failure(ctx, call, { mode: "dictation" });
			assert.ok(event.type === "error" && event.signIn, "the page leads to the sign-in");
			return event.message;
		};
		assert.match(await ask("before"), /needs a matching Google AI Studio API key/);

		const signIn = await ctx.get(CredentialSignIn, {});
		const attempt = await signIn.start({ flow: flowOf(Google), method: "api_key" }, ctx);
		const asked = await until(
			signIn.attempt,
			(now) => now?.status === "working" && now.prompt !== null,
			within("the question for the key", ctx),
		);
		assert.ok(asked?.status === "working" && asked.prompt);
		await signIn.answer({ prompt: asked.prompt.prompt, value: "not-a-real-key" }, ctx);
		await until(signIn.attempt, (now) => now?.status === "done", within("the sign-in", ctx));
		const place = withTicks(await ctx.get(Workspace, { workspace: pi }), "make");
		assert.ok(place);
		const made = await place.makeThing({ kind: Google.name, name: "Google", input: { attempt } }, ctx);
		// A header of another sort of sign-in: the worker finds and asks this provider, then refuses, so nothing is sent.
		const provider = await ctx.get(Google.contract, { workspace: pi, thing: made.thing as never });
		const configure = withTicks(provider, "configure");
		assert.ok(configure);
		await configure.setHeader({ name: "Authorization", value: "Bearer other" }, ctx);
		const models = await ctx.get(SessionModels, { workspace: session, agents: "own" });
		await until(models.providers, (now) => now.some((one) => one === made.thing), within("the provider", ctx));
		const message = await ask("after");
		assert.match(message, /could not use the Google AI Studio API key/);
		assert.ok(!message.includes("not-a-real-key"));
		await setSettings(defaultVoiceSettings, ctx);
	});
});

it("gives nobody without access to the session a channel", async () => {
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const leo = await person(server, { name: "Leo", in: [pi], role: "viewer" }, context);
	await as(leo, async (ctx) => {
		const held = await channel(ctx, "three");
		assert.equal(withTicks(held, "send"), undefined, "a viewer may not talk to the agent");
	});
});

it("serves the page's audio code at its own address", async () => {
	const response = await fetch(`http://127.0.0.1:${server.port}${audioWorkletPath}`);
	assert.equal(response.status, 200);
	assert.match(response.headers.get("content-type") ?? "", /javascript/);
	assert.match(await response.text(), /registerProcessor\('edgardo-voice'/);
});
