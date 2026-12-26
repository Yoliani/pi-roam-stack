// Which sign-in a call takes, and what it refuses: only a provider's own credential for its own address.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { authorizeVoice } from "../auth.ts";
import { defaultVoiceSettings, type VoiceSettings } from "../settings.ts";

const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "account-1" } };
const CODEX_TOKEN = `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const with_ = (change: Partial<VoiceSettings>) => ({ ...defaultVoiceSettings, ...change });
const REALTIME = with_({ openai: { ...defaultVoiceSettings.openai, model: "realtime-2.1" } });
const GEMINI = with_({ provider: "gemini" });
const GROK = with_({ provider: "grok" });

type Answer = { auth: { apiKey?: string; baseUrl?: string; headers?: Record<string, string> }; source?: string };
type Fake = {
	thing?: string;
	kind?: string;
	type?: string;
	method?: string;
	status?: string;
	name?: string;
	granted?: string[];
	live?: string;
	answer?: Answer | (() => Answer);
};
let authorized: string[] = [];
/** A model provider as the session's worker holds it. */
function provider(fake: Fake) {
	const { thing = "p1", type = "openai", method = "api_key", status = "signedIn", name = type } = fake;
	const granted = new Set(fake.granted ?? ["use"]);
	const info = { providerType: type, method, status };
	const { answer = { auth: { apiKey: "key-1" } } } = fake;
	return {
		thing,
		kind: fake.kind ?? `pi.providers.${type}`,
		granted,
		ref: {
			granted,
			name: { value: name },
			state: { value: { kind: fake.live ?? "live" } },
			info: { value: info },
			authorize: async () => {
				authorized.push(thing);
				const given = typeof answer === "function" ? answer() : answer;
				Object.assign(info, { status: fake.status ?? info.status });
				return given;
			},
		},
	};
}
const ask = (fakes: Fake[], settings: VoiceSettings, mode: "call" | "dictation" = "call", current?: string) => {
	authorized = [];
	return authorizeVoice(fakes.map(provider) as never, context, settings, mode, "s1", current);
};

it("takes a key for OpenAI, xAI and Google, each for its own address", async () => {
	const openai = await ask([{}], REALTIME);
	assert.deepEqual(
		[openai.token, openai.baseUrl, openai.headers.get("authorization")],
		["key-1", "https://api.openai.com/v1", "Bearer key-1"],
	);
	const grok = await ask([{ type: "xai", method: "oauth" }], GROK);
	assert.equal(grok.baseUrl, "https://api.x.ai/v1");
	const google = await ask([{ type: "google" }], GEMINI);
	assert.deepEqual([google.token, google.headers.get("authorization")], ["key-1", null]);
});

it("takes the Codex login for Codex Live and for every OpenAI dictation, with its account", async () => {
	const codex = { type: "openai-codex", method: "oauth", answer: { auth: { apiKey: CODEX_TOKEN }, source: "OAuth" } };
	for (const [settings, mode] of [
		[defaultVoiceSettings, "call"],
		[REALTIME, "dictation"],
	] as const) {
		const auth = await ask([{ thing: "key" }, { ...codex, thing: "login" }], settings, mode);
		assert.equal(auth.providerId, "login");
		assert.equal(auth.headers.get("chatgpt-account-id"), "account-1");
	}
	await assert.rejects(ask([{ ...codex, answer: { auth: { apiKey: "no-account" } } }], defaultVoiceSettings));
});

it("prefers the conversation's own provider, else the nearest, or the one named", async () => {
	const two = [{ thing: "far" }, { thing: "near" }];
	assert.equal((await ask(two, REALTIME)).providerId, "near");
	assert.equal((await ask(two, REALTIME, "call", "far")).providerId, "far");
	const named = with_({ openai: { ...REALTIME.openai, apiProvider: "Work" } });
	assert.equal((await ask([{ thing: "work", name: "Work" }, { thing: "own" }], named)).providerId, "work");
	await assert.rejects(ask([{}], named), /matching OpenAI API key/);
});

it("refuses a custom address, and never sends its key anywhere", async () => {
	const custom = (baseUrl: string) => [{ answer: { auth: { apiKey: "key-1", baseUrl } } }];
	for (const url of ["https://proxy.example/v1", "http://api.openai.com/v1", "https://api.openai.com.example/v1"])
		await assert.rejects(ask(custom(url), REALTIME), (error: Error) => {
			assert.match(error.message, /without custom configuration/);
			return !error.message.includes("key-1") && !error.message.includes(url);
		});
	assert.equal((await ask(custom("https://api.openai.com/v1/"), REALTIME)).baseUrl, "https://api.openai.com/v1");
});

it("asks no provider that is not the one wanted", async () => {
	const wrong: Fake[] = [
		{ granted: [] },
		{ status: "signedOut" },
		{ method: "oauth" },
		{ type: "anthropic" },
		{ live: "failed" },
		// Another plugin's provider of the same type name.
		{ kind: "acme.gateway.provider" },
		{ kind: "pi.providers.compatible" },
	];
	for (const fake of wrong) {
		await assert.rejects(ask([fake], REALTIME), /Voice needs a matching OpenAI API key/, JSON.stringify(fake));
		assert.deepEqual(authorized, []);
	}
});

it("refuses a credential of another sort than its sign-in says", async () => {
	await assert.rejects(ask([{ answer: { auth: { apiKey: "key-1" }, source: "OAuth" } }], REALTIME));
	await assert.rejects(ask([{ answer: { auth: { apiKey: " " } } }], REALTIME));
	const headers = { Authorization: "Bearer other" };
	await assert.rejects(ask([{ type: "google", answer: { auth: { apiKey: "key-1", headers } } }], GEMINI));
	const failing = () => {
		throw new Error("refused key-1");
	};
	await assert.rejects(ask([{ answer: failing }], REALTIME), (error: Error) => !error.message.includes("key-1"));
});
