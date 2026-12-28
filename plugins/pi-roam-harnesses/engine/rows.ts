// The harnesses' rows in Pi's lists of models, on the server: one object for the provider, whose id this names.

import { arr, bool, map, method, nul, obj, union, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ModelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessProvider, HarnessProviderId } from "./contract.ts";
import { Known, Learn } from "./now.ts";

export const Rows = harnessesPlugin.local("provider-models", {
	version: 3,
	params: { thing: HarnessProviderId },
	members: {
		rows: ModelRows,
		isOffered: bool(),
		/** What is known of the harnesses' own models, by harness. */
		known: map(Known),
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
