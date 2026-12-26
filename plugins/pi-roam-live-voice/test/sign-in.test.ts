// Which sign-ins the settings ask for, and how one stands: what the settings page says and offers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { voiceChannel } from "../channel.ts";
import type { VoiceEvent } from "../contract.ts";
import { defaultVoiceSettings, type VoiceSettings } from "../settings.ts";
import { connection, neededSignIns, SignInNeeded } from "../sign-in.ts";

const needs = (change: Partial<VoiceSettings>) =>
	neededSignIns({ ...defaultVoiceSettings, ...change }).map(({ signIn, uses }) => [
		signIn.provider,
		signIn.method,
		uses,
		signIn.name,
	]);

it("asks for each sign-in once, and for two where calls take a key and dictation the Codex login", () => {
	const { openai, grok } = defaultVoiceSettings;
	assert.deepEqual(needs({}), [["openai-codex", "oauth", "both", undefined]]);
	assert.deepEqual(needs({ openai: { ...openai, model: "realtime-2.1", apiProvider: "Work" } }), [
		["openai", "api_key", "call", "Work"],
		["openai-codex", "oauth", "dictation", undefined],
	]);
	assert.deepEqual(needs({ provider: "grok" }), [["xai", "oauth", "both", undefined]]);
	assert.deepEqual(needs({ provider: "grok", grok: { ...grok, access: "api_key" } }), [
		["xai", "api_key", "both", undefined],
	]);
	assert.deepEqual(needs({ provider: "gemini" }), [["google", "api_key", "both", undefined]]);
});

const KEY = { provider: "openai", method: "api_key", label: "OpenAI API key" } as const;
const row = (thing: string, change: { method?: string; status?: string; name?: string } = {}) => {
	const { method = "api_key", status = "signedIn", name = thing } = change;
	return { thing, name, from: null, info: { providerType: "openai", providerName: "OpenAI", method, status } };
};
const stands = (rows: ReturnType<typeof row>[], providers: string[], signIn: object = KEY, complete = true) => {
	const found = connection(signIn as never, rows as never, { complete, providers: providers as never });
	return "name" in found ? [found.kind, found.name] : [found.kind];
};

it("says connected only for a sign-in agents may use, the nearest first", () => {
	assert.deepEqual(stands([row("far"), row("near")], ["far", "near"]), ["connected", "near"]);
	assert.deepEqual(stands([row("far"), row("near")], ["far"]), ["connected", "far"]);
	assert.deepEqual(stands([row("near")], []), ["notShared", "near"]);
	assert.deepEqual(stands([row("near")], [], KEY, false), ["loading"], "its models are not in yet");
});

it("tells a sign-in that ended from one that is missing or of another sort", () => {
	assert.deepEqual(stands([row("old", { status: "signInAgain" })], ["old"]), ["again", "old"]);
	assert.deepEqual(stands([], []), ["missing"]);
	// Pi's OpenAI signed in with ChatGPT is neither a key nor the Codex login.
	assert.deepEqual(stands([row("chatgpt", { method: "oauth" })], ["chatgpt"]), ["missing"]);
	assert.deepEqual(stands([row("own")], ["own"], { ...KEY, name: "Work" }), ["missing"]);
	assert.deepEqual(stands([row("own", { name: "Work" })], ["own"], { ...KEY, name: "Work" }), ["connected", "Work"]);
});

it("marks only a failure that signing in would mend", async () => {
	for (const [error, signIn] of [
		[new SignInNeeded("Sign in."), true],
		[new Error("Busy."), undefined],
	] as const) {
		const told = Promise.withResolvers<VoiceEvent>();
		voiceChannel(told.resolve, () => Promise.reject(error)).start({ mode: "dictation" });
		const event = await told.promise;
		assert.equal(event.type === "error" && event.signIn, signIn);
	}
});
