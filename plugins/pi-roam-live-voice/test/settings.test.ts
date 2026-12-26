// The settings: what they hold, what is refused, and who may read and change them on a real things layer.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	checkValue,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetHost,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { VoiceSettingsKind } from "../contract.ts";
import { voicePlugin } from "../plugin.ts";
import { callInstructions, defaultPrompt, promptText } from "../prompt.ts";
import server from "../server.ts";
import {
	alternateVoice,
	defaultVoiceSettings,
	normalizeVoiceSettings,
	schema,
	type VoiceSettings,
} from "../settings.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let k: KindServer<typeof VoiceSettingsKind> | undefined;
afterEach(async () => {
	await k?.close();
	k = undefined;
});
const start = async () => {
	k = await kindServer({ name: voicePlugin.name, root: ROOT, server }, VoiceSettingsKind, context);
	return k;
};
/** The settings every Pi starts with, made at the plugin's start. */
const seeded = (at: KindServer<typeof VoiceSettingsKind>) =>
	at.host.root(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: at.pi, kind: VoiceSettingsKind.name, from: "" });
		const { rows } = await until(list.list, (now) => now.rows.length > 0, within("the seeded settings", ctx));
		const [row] = rows;
		const id = row && idOf(VoiceSettingsKind, row);
		assert.ok(id);
		return id;
	}, context);

it("has defaults that fit, with a hang-up after ten minutes", () => {
	assert.equal(checkValue(schema, defaultVoiceSettings), undefined);
	assert.equal(defaultVoiceSettings.idleMinutes, 10);
});

it("refuses values out of range", () => {
	const wrong: Partial<Record<keyof VoiceSettings, unknown>>[] = [
		{ idleMinutes: 0 },
		{ idleMinutes: 241 },
		{ idleMinutes: 1.5 },
		{ provider: "acme" },
		{ dictationMode: "always" },
		{ prompt: { version: 1, text: "" } },
		{ grok: { ...defaultVoiceSettings.grok, speed: 0 } },
		{ grok: { ...defaultVoiceSettings.grok, model: " padded " } },
		{ gemini: { ...defaultVoiceSettings.gemini, prefixPaddingMs: -1 } },
	];
	for (const change of wrong)
		assert.notEqual(checkValue(schema, { ...defaultVoiceSettings, ...change }), undefined, JSON.stringify(change));
	assert.equal(checkValue(schema, { ...defaultVoiceSettings, idleMinutes: null }), undefined);
});

it("puts a language code in one form and refuses one that is none", () => {
	const speaking = (languageCode: string) =>
		normalizeVoiceSettings({ ...defaultVoiceSettings, gemini: { ...defaultVoiceSettings.gemini, languageCode } });
	assert.equal(speaking("pt-br").gemini.languageCode, "pt-BR");
	assert.throws(() => speaking("not a language"), /language code/);
});

it("gives a passed caller another voice, whichever was chosen", () => {
	const other = alternateVoice(defaultVoiceSettings);
	const again = alternateVoice(other);
	for (const pick of [
		(s: VoiceSettings) => s.openai.v3Voice,
		(s: VoiceSettings) => s.openai.liveVoice,
		(s: VoiceSettings) => s.openai.realtimeVoice,
		(s: VoiceSettings) => s.grok.voice,
		(s: VoiceSettings) => s.gemini.voice,
	]) {
		assert.notEqual(pick(other), pick(defaultVoiceSettings));
		assert.notEqual(pick(again), pick(other));
	}
});

it("sends a prompt without its comments, and each provider's own rules with it", () => {
	assert.ok(!defaultPrompt.text.includes("<!--"));
	assert.throws(() => promptText("<!-- only this -->"), /Enter voice instructions/);
	assert.throws(() => promptText("<!-- open"), /unclosed/);
	const own = { prompt: { version: 1, text: "Speak like a pirate." } };
	for (const provider of ["openai", "grok", "gemini"] as const) {
		const text = callInstructions({ ...defaultVoiceSettings, ...own, provider });
		assert.match(text, /Speak like a pirate/);
		assert.match(text, /agent/);
	}
	for (const provider of ["openai", "grok", "gemini"] as const)
		assert.match(callInstructions({ ...defaultVoiceSettings, provider }), /Your name is Pi Roam Live Voice\./);
});

it("keeps what an editor saves, and refuses it to a viewer and a wrong value to anyone", async () => {
	const at = await start();
	const ann = await at.person("Ann");
	const thing = await seeded(at);
	await at.role(at.pi, thing, { kind: "person", person: ann.person }, "editor");
	await at.holding(ann, at.pi, thing, async (ref, ctx) => {
		assert.deepEqual(ref.settings?.value, defaultVoiceSettings);
		await ref.setSettings?.({ ...defaultVoiceSettings, provider: "grok", idleMinutes: null }, ctx);
		assert.ok(ref.settings);
		await until(ref.settings, (now) => now.provider === "grok" && now.idleMinutes === null, within("the save", ctx));
		const wrong = { ...defaultVoiceSettings, idleMinutes: 0 };
		await assert.rejects(async () => ref.setSettings?.(wrong, ctx));
		const blank = { ...defaultVoiceSettings, prompt: { version: 1, text: "<!-- nothing -->" } };
		await assert.rejects(async () => ref.setSettings?.(blank, ctx));
		assert.equal(ref.settings.value.provider, "grok");
	});
	const leo = await at.person("Leo");
	await at.role(at.pi, thing, { kind: "person", person: leo.person }, "viewer");
	await assert.rejects(at.holding(leo, at.pi, thing, async () => {}));
});

it("opens settings version 1 stored: its default reasoning becomes the lighter one, a chosen one stays", async () => {
	const { context: now } = defaultVoiceSettings;
	assert.equal(now.reasoning, "low");
	const stored = (reasoning: VoiceSettings["context"]["reasoning"]) => ({
		...defaultVoiceSettings,
		provider: "grok" as const,
		context: { ...now, reasoning },
	});
	for (const [before, after] of [
		["high", "low"],
		["medium", "medium"],
	] as const) {
		const old = voicePlugin.thingValue(VoiceSettingsKind, "config", {
			version: 1,
			schema,
			// A value like this is not written: the default stands for it.
			empty: { ...defaultVoiceSettings, context: { ...now, reasoning: "high" as const } },
		});
		const first = defineFacet((host: FacetHost<PiRoamPrincipal>) => {
			thingServer(host, VoiceSettingsKind, {
				values: [old],
				making: async (made, ctx) => void (await old.start(made.thing, stored(before), ctx)),
				implement: ({ thing, self }) => {
					const config = old.at(self, thing);
					return { settings: () => config.value, setSettings: async (value) => value };
				},
			});
		});
		k = await kindServer({ name: voicePlugin.name, root: ROOT, server: first }, VoiceSettingsKind, context);
		const thing = await seeded(k);
		const ann = await k.person("Ann");
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
		const read = () => k?.holding(ann, k.pi, thing, async (ref) => ref.settings?.value);
		assert.deepEqual(await read(), stored(before));
		await k.world.reload(voicePlugin.name, context, server);
		assert.deepEqual(await read(), stored(after));
		await k.close();
		k = undefined;
	}
});

it("starts settings made below from the ones in effect there", async () => {
	const at = await start();
	const ann = await at.person("Ann");
	const thing = await seeded(at);
	await at.role(at.pi, thing, { kind: "person", person: ann.person }, "editor");
	await at.holding(ann, at.pi, thing, async (ref, ctx) => {
		await ref.setSettings?.({ ...defaultVoiceSettings, idleMinutes: 25 }, ctx);
	});
	const below = await at.workspace(ids.session("below"));
	const own = await at.thingIn(below);
	await at.role(below, own, { kind: "person", person: ann.person }, "editor");
	await at.holding(ann, below, own, async (ref, ctx) => {
		assert.ok(ref.settings);
		await until(ref.settings, (now) => now.idleMinutes === 25, within("the inherited settings", ctx));
	});
});
