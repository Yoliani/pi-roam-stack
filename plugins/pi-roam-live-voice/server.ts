import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, thingServer } from "@earendil-works/pi-roam/v1/server";
import { VoiceSettingsKind } from "./contract.ts";
import { audioWorkletPath, voicePlugin } from "./plugin.ts";
import { promptText } from "./prompt.ts";
import {
	defaultVoiceSettings,
	migrateVoiceSettings,
	normalizeVoiceSettings,
	SETTINGS_VERSION,
	schema,
	type VoiceSettings,
} from "./settings.ts";
import { VOICE_AUDIO_WORKLET } from "./shared/browser/audio-worklet.ts";
import { inheritedSettings } from "./shared/roam-settings/inherited.ts";

const settings = voicePlugin.thingValue(VoiceSettingsKind, "config", {
	version: SETTINGS_VERSION,
	schema,
	empty: defaultVoiceSettings,
	migrate: (old) => migrateVoiceSettings(old as VoiceSettings),
});
export default defineFacet((host, self) => {
	thingServer(host, VoiceSettingsKind, {
		values: [settings],
		making: async (made, ctx) => {
			const { settings: start } = await inheritedSettings(
				VoiceSettingsKind,
				made,
				{ settings: defaultVoiceSettings },
				ctx,
			);
			await settings.start(made.thing, start, ctx);
		},
		implement: ({ thing, self }) => {
			const config = settings.at(self, thing);
			return {
				settings: () => config.value,
				setSettings: async (input, ctx) => {
					const saved = normalizeVoiceSettings(input);
					if (saved.prompt) promptText(saved.prompt.text);
					await config.update(() => saved, ctx);
					return saved;
				},
			};
		},
	});
	// Roam's CSP disallows blob scripts. Allow only this immutable program,
	// never a path prefix or content supplied by a caller.
	const source = new TextEncoder().encode(VOICE_AUDIO_WORKLET);
	self.contribute(Http, {
		scripts: [audioWorkletPath],
		routes: {
			[`GET ${audioWorkletPath}`]: {
				public: true,
				handler: async () => ({
					kind: "bytes",
					mime: "text/javascript",
					size: source.length,
					read: async (offset, length) => source.subarray(offset, offset + length),
				}),
			},
		},
	});
});
