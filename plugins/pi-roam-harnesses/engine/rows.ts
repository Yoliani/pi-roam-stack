// The harnesses' rows in Pi's lists of models, on the server: one object for the provider, whose id this names.

import {
	arr,
	bool,
	int,
	map,
	method,
	nul,
	obj,
	type Static,
	str,
	union,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ModelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { EngineSettings, HarnessProvider, HarnessProviderId } from "./contract.ts";
import { Known, Learn } from "./now.ts";

/** The provider's settings, with what stood when chats got levels: `since`, 0 for a moment before it is known. */
export const Kept = obj({
	settings: EngineSettings,
	isOffered: bool(),
	since: int({ min: 0 }),
	/** The harnesses that started by their own settings before then: chats of that time go on so. */
	before: arr(str<HarnessId>({ max: HARNESS_ID_MAX })),
});
export type Kept = Static<typeof Kept>;

export const Rows = harnessesPlugin.local("provider-models", {
	version: 4,
	params: { thing: HarnessProviderId },
	members: {
		rows: ModelRows,
		isOffered: bool(),
		kept: Kept,
		/** What is known of the harnesses' own models, by harness. */
		known: map(Known),
		/** Chats made from now on have levels: the first time alone. */
		start: method(),
		/** Offers the harnesses from now on. */
		offer: method(),
		learn: Learn,
		/** The efforts known of a model; `null`: none told yet. */
		effortsOf: method(obj({ model: ModelId }), union([nul(), arr(ThinkingLevel)])),
	},
});

/** How many keys are looked through: the least of their ids then sorts before any made by time, and nearly any other. */
const KEYS = 4_096;

/** The key of the provider in the Pi whose id is `pi`: always the same one there. */
export function keyIn(pi: WorkspaceId): string {
	const ids = Array.from({ length: KEYS }, (_, at) => {
		const key = `harnesses-${at}`;
		return { key, id: String(thingIdFor(pi, HarnessProvider, key)) };
	});
	return ids.reduce((least, one) => (one.id < least.id ? one : least)).key;
}
