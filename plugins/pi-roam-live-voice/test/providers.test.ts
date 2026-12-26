// What each provider is sent and how its answers are read, against a fake service on this machine (`fake-provider.ts`).
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { obj, str } from "@earendil-works/pi-roam/v1";
import type { VoiceEvent } from "../contract.ts";
import { start as dictation } from "../dictation.ts";
import { start as gemini } from "../gemini.ts";
import { start as grok } from "../grok.ts";
import { start as openai } from "../openai.ts";
import type { VoiceContext, VoiceSession } from "../provider.ts";
import { defaultVoiceSettings, type VoiceSettings } from "../settings.ts";
import { toolbox, voiceTool } from "../tools.ts";
import { type FakeProvider, fakeProvider } from "./fake-provider.ts";

const KEY = "test-credential-0123456789";
let fake: FakeProvider;
let abort: AbortController;
let events: VoiceEvent[];
let asked: { text: string; id: string | undefined; spoken: string | undefined }[];
let said: [string, string][];
let heard: string[];
let ended: (Error | undefined)[];
let working: boolean;
let refreshed: number;

const PROXIES = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"];
const proxies = PROXIES.map((name) => [name, process.env[name]] as const);

beforeEach(async () => {
	for (const name of PROXIES) delete process.env[name];
	fake = await fakeProvider();
	abort = new AbortController();
	events = [];
	asked = [];
	said = [];
	heard = [];
	ended = [];
	working = false;
	refreshed = 0;
});
afterEach(async () => {
	abort.abort();
	await fake.close();
	for (const [name, value] of proxies) if (value !== undefined) process.env[name] = value;
});

const lookUp = voiceTool({
	name: "look_up",
	description: "Looks up",
	parameters: obj({ word: str() }),
	execute: ({ word }) => ({ meaning: word.toUpperCase() }),
});

function context(change: Partial<VoiceSettings>, more: Partial<VoiceContext> = {}): VoiceContext {
	const settings = { ...defaultVoiceSettings, ...change };
	const headers = new Headers({ authorization: `Bearer ${KEY}` });
	const auth = { providerId: "p1", token: KEY, headers, baseUrl: "https://api.openai.com/v1" } as VoiceContext["auth"];
	return {
		settings,
		auth,
		refreshAuth: async () => {
			refreshed++;
			return auth;
		},
		signal: abort.signal,
		instructions: "Be brief.",
		context: "We were fixing the shop.",
		arrived: false,
		tools: toolbox([lookUp], settings.provider, {
			session: "s1",
			conversation: "c1",
			person: "ada",
			signal: abort.signal,
		} as never),
		delegate: async (text, id, spoken) => {
			asked.push({ text, id, spoken });
			return "Accepted.";
		},
		said: (role, text) => said.push([role, text]),
		speaking: () => {},
		working: () => working,
		overheard: (text) => heard.push(text),
		spent: () => {},
		emit: (event) => events.push(event),
		drain: async () => {},
		end: (error) => ended.push(error),
		...more,
	};
}
async function eventually(done: () => boolean) {
	while (!done()) await new Promise((next) => setTimeout(next, 5));
}
/** What the page was told to send the provider, by type. */
const sent = (type: string) =>
	events.flatMap((event) => (event.type === "data" ? [JSON.parse(event.data)] : [])).filter((e) => e.type === type);
const tell = (live: VoiceSession, event: object) => live.data?.(JSON.stringify(event));
const OFFER = "v=0\r\noffer";
const withModel = (model: VoiceSettings["openai"]["model"]) => ({
	openai: { ...defaultVoiceSettings.openai, model },
});

it("sets an OpenAI Realtime call up at OpenAI alone, and hands a spoken task over once", async () => {
	const live = await openai(context(withModel("realtime-2.1"), { offer: OFFER }));
	assert.deepEqual(fake.hosts, ["api.openai.com"]);
	const [post] = fake.posted;
	assert.equal(post?.path, "/v1/realtime/calls");
	assert.equal(post?.headers.authorization, `Bearer ${KEY}`);
	assert.match(post?.body ?? "", /v=0/);
	assert.match(post?.body ?? "", /"name":"look_up"/);
	assert.deepEqual(events[0], { type: "answer", sdp: "v=0\r\n" });
	assert.ok(!JSON.stringify(events).includes(KEY), "the page never gets the credential");

	tell(live, { type: "input_audio_buffer.speech_started" });
	tell(live, { type: "input_audio_buffer.speech_stopped" });
	const call = { type: "function_call", call_id: "k1", name: "send_task", arguments: '{"request":"Run the tests"}' };
	const done = (id: string, output: object[]) => ({
		type: "response.done",
		response: { id, status: "completed", output },
	});
	tell(live, { type: "response.created", response: { id: "r1" } });
	tell(live, done("r1", [call]));
	await eventually(() => sent("conversation.item.create").some(({ item }) => item.call_id === "k1"));
	assert.equal(asked.length, 1);
	assert.equal(asked[0]?.spoken, "Run the tests");
	assert.equal(asked[0]?.id, "k1");
	// Without new speech the model may not ask again.
	tell(live, { type: "response.created", response: { id: "r2" } });
	tell(live, done("r2", [{ ...call, call_id: "k2" }]));
	await eventually(() => sent("conversation.item.create").some(({ item }) => item.call_id === "k2"));
	assert.equal(asked.length, 1);

	tell(live, { type: "response.created", response: { id: "r3" } });
	tell(live, done("r3", [{ type: "function_call", call_id: "k3", name: "look_up", arguments: '{"word":"pi"}' }]));
	await eventually(() => sent("conversation.item.create").some(({ item }) => item.call_id === "k3"));
	const result = sent("conversation.item.create").find(({ item }) => item.call_id === "k3");
	assert.deepEqual(JSON.parse(result.item.output), { meaning: "PI" });

	live.outcome?.("All green.", "k1");
	assert.ok(sent("conversation.item.create").some(({ item }) => item.content?.[0]?.text === "All green."));
	await live.close();
});

it("follows no redirect with a credential, and says what an OpenAI refusal means", async () => {
	fake.answers({ status: 307, headers: { location: "https://elsewhere.example/v1/realtime/calls" } });
	await assert.rejects(openai(context(withModel("realtime-2.1"), { offer: OFFER })));
	assert.deepEqual(fake.hosts, ["api.openai.com"]);
	fake.answers({ status: 401, body: `Incorrect API key provided: ${KEY}` });
	await assert.rejects(openai(context(withModel("realtime-2.1"), { offer: OFFER })), (error: Error) => {
		assert.match(error.message, /HTTP 401.*Check your API key/);
		return !error.message.includes(KEY);
	});
});

it("matches a Codex Live answer to its own delegation", async () => {
	const ctx = context(withModel("codex-live-1.1"), { offer: OFFER });
	ctx.auth.baseUrl = "https://chatgpt.com/backend-api/codex";
	const live = await openai(ctx);
	assert.deepEqual(fake.hosts, ["chatgpt.com"]);
	assert.match(fake.posted[0]?.path ?? "", /^\/backend-api\/codex\/realtime\/calls\?/);
	tell(live, { type: "turn.created", turn: { id: "t1", role: "user" } });
	tell(live, { type: "input_transcript.added", item: { text: "Run <the> tests" } });
	const content = [{ type: "input_text", text: "Run <the> tests" }];
	const item = { id: "d1", type: "delegation", target: "client", content };
	tell(live, { type: "delegation.created", item });
	assert.equal(asked[0]?.id, "d1");
	assert.match(asked[0]?.text ?? "", /<input>Run &lt;the&gt; tests<\/input>/);
	tell(live, { type: "delegation.created", item });
	assert.equal(asked.length, 1, "the same delegation is not sent twice");
	live.outcome?.("Done.", "d1");
	const [append] = sent("delegation.context.append");
	assert.deepEqual([append.delegation_item_id, append.content[0].text], ["d1", "Done."]);
	await live.close();
});

it("starts GPT Live with the API's own session and ends when the provider does", async () => {
	fake.answers({ status: 201, body: JSON.stringify({ transport: { sdp: "v=0\r\nlive" } }) });
	const live = await openai(context(withModel("api-live-1.1"), { offer: OFFER }));
	assert.equal(fake.posted[0]?.path, "/v1/live/sessions");
	live.announce?.("Early news");
	assert.equal(sent("session.commentary.append").length, 0, "nothing before the session started");
	tell(live, { type: "session.started" });
	assert.equal(sent("session.instructions.append").length > 0, true);
	assert.ok(sent("session.commentary.append").some(({ content }) => content === "Early news"));
	tell(live, { type: "session.closed" });
	assert.match(ended[0]?.message ?? "", /ended the call/);
	await live.close();
});

const GROK = { provider: "grok" } as const;

it("runs a Grok call: greeting, speech, a task, its answer and the caller cutting in", async () => {
	const starting = grok(context(GROK));
	const socket = await fake.opened();
	assert.deepEqual(fake.hosts, ["api.x.ai"]);
	assert.equal(socket.request.headers.authorization, `Bearer ${KEY}`);
	const { session } = (await socket.next()) as { session: { tools: { name: string }[]; instructions: string } };
	assert.ok(session.tools.some(({ name }) => name === "look_up"));
	assert.equal(session.instructions, "Be brief.");
	socket.send({ type: "session.updated" });
	const live = await starting;
	await socket.until("response.create");
	live.audio(Buffer.alloc(960));
	assert.equal(typeof (await socket.until("input_audio_buffer.append")).audio, "string");

	socket.send({ type: "response.created", response: { id: "r1" } });
	const delta = Buffer.alloc(480).toString("base64");
	socket.send({ type: "response.output_audio.delta", response_id: "r1", item_id: "i1", delta });
	await eventually(() => events.some(({ type }) => type === "audio"));
	const call = { type: "response.function_call_arguments.done", response_id: "r1", call_id: "k1", name: "send_task" };
	socket.send({ ...call, arguments: '{"request":"Run the tests"}' });
	const receipt = (await socket.until("conversation.item.create")) as { item: { call_id: string; output: string } };
	assert.deepEqual([receipt.item.call_id, JSON.parse(receipt.item.output)], ["k1", { accepted: true }]);
	assert.equal(asked[0]?.spoken, "Run the tests");
	socket.send({ type: "input_audio_buffer.speech_started" });
	await eventually(() => events.some(({ type }) => type === "clear"));
	socket.send({ type: "input_audio_buffer.speech_stopped" });
	socket.send({ type: "conversation.item.input_audio_transcription.completed", transcript: "Wait" });
	await eventually(() => said.length === 1);
	assert.deepEqual(said, [["user", "Wait"]]);
	await live.close();
});

it("reconnects a dropped Grok call once, not again right after", async () => {
	const starting = grok(context(GROK));
	const first = await fake.opened();
	await first.next();
	first.send({ type: "session.updated" });
	const live = await starting;
	first.socket.terminate();
	const second = await fake.opened();
	assert.equal(refreshed, 1);
	await second.next();
	second.send({ type: "session.updated" });
	await eventually(() => events.some((event) => event.type === "stage" && event.stage === "connected"));
	second.socket.terminate();
	await eventually(() => ended.length === 1);
	assert.match(ended[0]?.message ?? "", /closed/);
	assert.deepEqual(fake.hosts, ["api.x.ai", "api.x.ai"]);
	await live.close();
});

const GEMINI = { provider: "gemini" } as const;

it("runs a Gemini call: setup, a task and its result", async () => {
	const starting = gemini(context(GEMINI));
	const socket = await fake.opened();
	assert.deepEqual(fake.hosts, ["generativelanguage.googleapis.com"]);
	const { setup } = (await socket.next()) as { setup: { systemInstruction: { parts: { text: string }[] } } };
	assert.match(setup.systemInstruction.parts[0]?.text ?? "", /Be brief[\s\S]*fixing the shop/);
	socket.send({ setupComplete: {} });
	const live = await starting;
	await socket.until("clientContent");
	socket.send({ serverContent: { inputTranscription: { text: "Run the tests" } } });
	socket.send({ toolCall: { functionCalls: [{ id: "g1", name: "send_task", args: { request: "Run the tests" } }] } });
	const { toolResponse } = (await socket.until("toolResponse")) as {
		toolResponse: { functionResponses: { id: string; response: { result: { submitted: boolean } } }[] };
	};
	assert.equal(toolResponse.functionResponses[0]?.id, "g1");
	assert.equal(toolResponse.functionResponses[0]?.response.result.submitted, true);
	assert.equal(asked[0]?.spoken, "Run the tests");
	assert.deepEqual(said, [["user", "Run the tests"]]);
	socket.send({ serverContent: { turnComplete: true } });
	live.outcome?.("All green.");
	assert.match(JSON.stringify(await socket.until("clientContent")), /Completed reply:\\nAll green/);
	await live.close();
});

const LATE = "Summary: we chose the blue cart.";

it("gives an OpenAI voice a late summary silently, and holds GPT Live's until it started", async () => {
	for (const [model, silent, loud] of [
		["codex-live-1.1", "session.context.append", "delegation.context.append"],
		["realtime-2.1", "conversation.item.create", "response.create"],
	] as const) {
		events = [];
		const live = await openai(context(withModel(model), { offer: OFFER }));
		// Past the greeting, which may still be asked for.
		await new Promise((next) => setTimeout(next, 20));
		events = [];
		live.summary?.(LATE);
		await new Promise((next) => setTimeout(next, 20));
		const [append, ...more] = sent(silent);
		assert.match(JSON.stringify(append), /blue cart/, model);
		assert.deepEqual([more, sent(loud)], [[], []], model);
		if (model === "codex-live-1.1") assert.equal(append.channel, "commentary");
		await live.close();
	}
	events = [];
	fake.answers({ status: 201, body: JSON.stringify({ transport: { sdp: "v=0\r\nlive" } }) });
	const live = await openai(context(withModel("api-live-1.1"), { offer: OFFER }));
	live.summary?.(LATE);
	assert.equal(sent("session.thinking.append").length, 0);
	tell(live, { type: "session.started" });
	assert.match(JSON.stringify(sent("session.thinking.append")), /blue cart/);
	assert.equal(sent("session.commentary.append").length, 0);
	await live.close();
});

it("gives Grok a late summary between turns without asking it to speak, and again when it reconnects", async () => {
	const starting = grok(context(GROK));
	const first = await fake.opened();
	first.send({ type: "session.updated" });
	const live = await starting;
	await first.until("response.create");
	first.send({ type: "response.created", response: { id: "r1" } });
	live.summary?.(LATE);
	live.audio(Buffer.alloc(960));
	await first.until("input_audio_buffer.append");
	first.send({ type: "response.done", response: { id: "r1", status: "completed", output: [] } });
	assert.match(JSON.stringify(await first.next()), /work_landed/, "only once the voice finished");
	assert.match(JSON.stringify(await first.next()), /blue cart/);
	live.audio(Buffer.alloc(960));
	assert.equal((await first.next()).type, "input_audio_buffer.append", "no answer is asked for");
	first.socket.terminate();
	const second = await fake.opened();
	await second.next();
	second.send({ type: "session.updated" });
	await second.next();
	const again = JSON.stringify(await second.next());
	assert.match(again, /fixing the shop[\s\S]*blue cart/);
	await live.close();
});

it("gives Gemini a late summary once nobody speaks, as no turn of its own", async () => {
	const starting = gemini(context(GEMINI));
	const socket = await fake.opened();
	await socket.next();
	socket.send({ setupComplete: {} });
	const live = await starting;
	await socket.until("clientContent");
	live.summary?.(LATE);
	live.audio(Buffer.alloc(9600, 1));
	assert.ok("realtimeInput" in (await socket.next()), "not into the greeting");
	socket.send({ serverContent: { turnComplete: true } });
	const { clientContent } = (await socket.until("clientContent")) as { clientContent: { turnComplete: boolean } };
	assert.match(JSON.stringify(clientContent), /blue cart/);
	assert.equal(clientContent.turnComplete, false);
	await live.close();
});

it("never shows Gemini's address, which carries the key, when it refuses", async () => {
	fake.refuses(403);
	await assert.rejects(gemini(context(GEMINI)), (error: Error) => {
		assert.match(error.message, /HTTP 403/);
		return !error.message.includes(KEY);
	});
});

/** Dictation with OpenAI signs in with a Codex login. */
function codex() {
	const ctx = context({});
	ctx.auth.baseUrl = "https://chatgpt.com/backend-api/codex";
	return ctx;
}

it("dictates with OpenAI, Grok and Gemini", async () => {
	const speech = Buffer.alloc(9600, 1);
	const one = dictation(codex());
	const openaiSocket = await fake.opened();
	assert.equal(((await openaiSocket.next()) as { session: { type: string } }).session.type, "transcription");
	const openaiLive = await one;
	openaiLive.audio(speech);
	const openaiText = openaiLive.finish?.();
	await openaiSocket.until("input_audio_buffer.commit");
	openaiSocket.send({ type: "conversation.item.input_audio_transcription.completed", transcript: " Hello " });
	assert.deepEqual(await openaiText, { text: "Hello" });

	const two = dictation(context(GROK));
	const grokSocket = await fake.opened();
	assert.match(grokSocket.request.url ?? "", /^\/v1\/stt\?/);
	grokSocket.send({ type: "transcript.created" });
	const grokLive = await two;
	grokLive.audio(speech);
	await grokSocket.until("binary");
	grokSocket.send({ type: "transcript.partial", text: "Hel", is_final: false, speech_final: false });
	await eventually(() => events.some((event) => event.type === "preview" && event.text === "Hel"));
	const grokText = grokLive.finish?.();
	await grokSocket.until("audio.done");
	grokSocket.send({ type: "transcript.done", text: "Hello" });
	assert.deepEqual(await grokText, { text: "Hello" });

	const three = dictation(context(GEMINI));
	const geminiSocket = await fake.opened();
	await geminiSocket.next();
	geminiSocket.send({ setupComplete: {} });
	const geminiLive = await three;
	geminiLive.audio(speech);
	const geminiText = geminiLive.finish?.();
	await geminiSocket.until("realtimeInput");
	geminiSocket.send({ serverContent: { inputTranscription: { text: "Hello" } } });
	assert.deepEqual(await geminiText, { text: "Hello" });
	assert.deepEqual(fake.hosts, ["api.openai.com", "api.x.ai", "generativelanguage.googleapis.com"]);
});

it("asks to sign in again when OpenAI refuses the login for dictation", async () => {
	fake.refuses(401);
	await assert.rejects(dictation(codex()), /Sign in to OpenAI Codex again/);
});
