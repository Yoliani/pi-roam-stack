import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const voicePlugin = plugin("edgardo.voice");

/** Where the page gets its audio code. */
export const audioWorkletPath = "/edgardo.voice/audio-worklet.js";
