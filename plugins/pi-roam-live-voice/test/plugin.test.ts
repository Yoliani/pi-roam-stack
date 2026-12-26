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
import { defaultVoiceSettings, type VoiceSettings } from "../settings.ts";
import { type FakeProvider, fakeProvider } from "./fake-provider.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let server: TestServer;
let fake: FakeProvider;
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
	// A session's worker is a process of its own: it takes the stand-in with its environment.
	fake = await fakeProvider();
	process.env.VOICE_FAKE_PORT = String(fake.port);
	process.env.NODE_OPTIONS = `--import ${new URL("./fake-tls.mjs", import.meta.url).href}`;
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
	await fake?.close();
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
async function eventually(done: () => boolean) {
	while (!done()) await new Promise((next) => setTimeout(next, 5));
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

const pi = () => server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);

/** Changes the settings every session uses, and waits for the session's worker to have them. */
async function set(ctx: Ctx<PiRoamPrincipal>, change: Partial<VoiceSettings>) {
	const workspace = await pi();
	const list = await ctx.get(ThingsList, { workspace, kind: VoiceSettingsKind.name, from: "" });
	const [row] = (await until(list.list, ({ rows }) => rows.length > 0, within("the settings", ctx))).rows;
	const settings = await ctx.get(VoiceSettingsKind.contract, { workspace, thing: row?.thing as never });
	const { setSettings } = withTicks(settings, "configure") ?? {};
	assert.ok(setSettings);
	const next = await setSettings({ ...defaultVoiceSettings, ...change }, ctx);
	const held = withTicks(await channel(ctx, "settings"), "send");
	assert.ok(held);
	await until(held.controls, (now) => now?.provider === next.provider, within("the new settings", ctx));
}

/** A Google provider at Pi, signed in to as the settings do it, once the session's agent may use it. */
async function googleProvider(ctx: Ctx<PiRoamPrincipal>) {
	const Google = builtInKindOf("google");
	assert.ok(Google);
	const workspace = await pi();
	const signIn = await ctx.get(CredentialSignIn, {});
	const attempt = await signIn.start({ flow: flowOf(Google), method: "api_key" }, ctx);
	const asked = await until(
		signIn.attempt,
		(now) => now?.attempt === attempt && now.status === "working" && now.prompt !== null,
		within("the question for the key", ctx),
	);
	assert.ok(asked?.status === "working" && asked.prompt);
	await signIn.answer({ prompt: asked.prompt.prompt, value: "not-a-real-key" }, ctx);
	await until(signIn.attempt, (now) => now?.status === "done", within("the sign-in", ctx));
	const place = withTicks(await ctx.get(Workspace, { workspace }), "make");
	assert.ok(place);
	const { thing } = await place.makeThing({ kind: Google.name, name: "Google", input: { attempt } }, ctx);
	const models = await ctx.get(SessionModels, { workspace: session, agents: "own" });
	await until(models.providers, (now) => now.some((one) => one === thing), within("the provider", ctx));
	return { thing: thing as never, provider: await ctx.get(Google.contract, { workspace, thing: thing as never }) };
}

it("takes a model provider signed in to the way the settings do, in a session that was open before", async () => {
	await as(ada, async (ctx) => {
		await set(ctx, { provider: "gemini" });
		const ask = async (call: string) => {
			const { event } = await failure(ctx, call, { mode: "dictation" });
			assert.ok(event.type === "error" && event.signIn, "the page leads to the sign-in");
			return event.message;
		};
		assert.match(await ask("before"), /needs a matching Google AI Studio API key/);
		const { provider } = await googleProvider(ctx);
		// A header of another sort of sign-in: the worker finds and asks this provider, then refuses, so nothing is sent.
		const configure = withTicks(provider, "configure");
		assert.ok(configure);
		await configure.setHeader({ name: "Authorization", value: "Bearer other" }, ctx);
		const message = await ask("after");
		assert.match(message, /could not use the Google AI Studio API key/);
		assert.ok(!message.includes("not-a-real-key"));
		await set(ctx, {});
	});
});

it("hears the caller before the summary is made, gives it to the voice later, and goes on without one", async () => {
	await as(ada, async (ctx) => {
		const { thing, provider } = await googleProvider(ctx);
		const rows = await provider.models.watch(ctx);
		const model = rows.value.rows.find(({ model }) => model.startsWith("gemini"))?.model;
		await rows.stop();
		assert.ok(model);
		await set(ctx, {
			provider: "gemini",
			context: { ...defaultVoiceSettings.context, model: { provider: thing, modelId: model } },
		});
		/** A connected call: what the page heard of it, and its provider's side. */
		const call = async (name: string) => {
			const send = withTicks(await channel(ctx, name), "send");
			assert.ok(send);
			const events: VoiceEvent[] = [];
			await send.output.on(({ value }) => void events.push(value), ctx);
			await send.start({ mode: "call" }, ctx);
			const socket = await fake.opened();
			const { setup } = (await socket.next()) as { setup: { systemInstruction: object } };
			socket.send({ setupComplete: {} });
			await eventually(() => events.some(({ type }) => type === "ready"));
			await send.input({ type: "connected" }, ctx);
			await socket.until("clientContent");
			socket.send({ serverContent: { turnComplete: true } });
			const pcm = Buffer.alloc(9600, 1).toString("base64");
			await send.input({ type: "audio", data: pcm }, ctx);
			await socket.until("realtimeInput");
			return { send, events, socket, setup: JSON.stringify(setup.systemInstruction) };
		};
		const first = await call("history");
		assert.equal(fake.posted.length, 0, "nothing to sum up yet");
		first.socket.send({
			serverContent: { inputTranscription: { text: `Blue cart. ${"Long story. ".repeat(120)}` } },
		});
		first.socket.send({ serverContent: { turnComplete: true } });
		await new Promise((next) => setTimeout(next, 200));
		await first.send.stop(ctx);

		// The summary's model says nothing for now.
		const release = fake.holds();
		const second = await call("slow");
		assert.match(second.setup, /The latest messages[\s\S]*Blue cart/);
		await eventually(() => fake.posted.length === 1);
		assert.match(fake.posted[0]?.path ?? "", /generateContent/i);
		// A caller passed here is taken over as soon, not after the summary.
		await second.send.stop(ctx);
		const passed = withTicks(await channel(ctx, "passed"), "send");
		assert.ok(passed);
		const prepared = Promise.withResolvers<void>();
		await passed.output.on(({ value }) => {
			if (value.type === "prepared") prepared.resolve();
		}, ctx);
		const from = { session, agent: "main", name: "Elsewhere" };
		await passed.start({ mode: "call", arrival: { from, note: "", alternate: true } }, ctx);
		await prepared.promise;
		await passed.stop(ctx);
		const third = await call("late");
		const part = {
			candidates: [{ content: { role: "model", parts: [{ text: "SUMMED UP" }] }, finishReason: "STOP" }],
		};
		fake.answers({
			status: 200,
			body: `data: ${JSON.stringify(part)}\n\n`,
			headers: { "content-type": "text/event-stream" },
		});
		release();
		const late = (await third.socket.until("clientContent")) as { clientContent: { turnComplete: boolean } };
		assert.match(JSON.stringify(late), /Summary of the conversation before this call, background only:\\nSUMMED UP/);
		assert.equal(late.clientContent.turnComplete, false, "the voice is not asked to speak");
		third.socket.send({ serverContent: { inputTranscription: { text: "Something new." } } });
		third.socket.send({ serverContent: { turnComplete: true } });
		await new Promise((next) => setTimeout(next, 200));
		await third.send.stop(ctx);

		fake.answers({ status: 400, body: "{}" });
		const fourth = await call("failed");
		await eventually(() => fourth.events.some(({ type }) => type === "notice"));
		const notice = fourth.events.find((event) => event.type === "notice");
		assert.match(notice?.type === "notice" ? notice.message : "", /Could not summarise.*goes on without it/);
		await fourth.send.input({ type: "audio", data: Buffer.alloc(9600, 1).toString("base64") }, ctx);
		await fourth.socket.until("realtimeInput");
		assert.ok(!fourth.events.some(({ type }) => type === "error" || type === "ended"));
		await fourth.send.stop(ctx);
		await set(ctx, {});
	});
});

it("gives nobody without access to the session a channel", async () => {
	const leo = await person(server, { name: "Leo", in: [await pi()], role: "viewer" }, context);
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
