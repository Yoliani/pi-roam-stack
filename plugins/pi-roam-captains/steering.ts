// Whose words direct a captain, for other plugins' server code, such as this repository's Guests. It is known to them by
// its name (`edgardo.captains.steering`, version 1). A local contract: no page and no agent reaches it.

import {
	arr,
	type FacetHost,
	invalid,
	isChordError,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	SessionId,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { nameOf } from "./members.ts";
import { captainsPlugin } from "./plugin.ts";
import { CaptainStore } from "./store.ts";
import { isAway, maySteer } from "./tagging.ts";

/** The most captains asked about at once. */
const ASKED_MAX = 100;

/** Who asks declares it anew, member for member the same: any difference, a limit in a schema too, is refused. */
export const Steering = captainsPlugin.local("steering", {
	version: 1,
	params: {},
	members: {
		/**
		 * Of `captains`, those `person`'s words direct now, in that order, each once. One archived, gone or without its chat
		 * is left out. Asking may change something: `maySteer` first takes back access of the captain's that no longer
		 * stands, as the look every few seconds does.
		 */
		among: method(
			obj({ person: PersonId, captains: arr(WorkspaceId) }),
			arr(obj({ captain: WorkspaceId, session: SessionId, name: str(), about: str() })),
		),
	},
});

/** Serves `Steering` on `host`. */
export function serveSteering(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Steering, (_params, self) => {
		const store = self.get(CaptainStore, {});
		const runtime = self.registry(ServerRuntime);
		return {
			among: async ({ person, captains }, ctx) => {
				if (captains.length > ASKED_MAX)
					throw invalid("args", `captains: at most ${ASKED_MAX} captains can be asked about at once`);
				return runtime.value.host.root(async (root) => {
					const found = await Promise.all(
						[...new Set(captains)].map(async (captain) => {
							const row = await store.of({ captain }, root);
							if (row === null || row.session === "") return [];
							const { session, about } = row;
							try {
								const led = { ...row, session };
								if ((await isAway(led, root)) || !(await maySteer(person, led, root))) return [];
								return [{ captain, session, name: await nameOf(captain, root), about }];
							} catch (error) {
								// Archived or removed meanwhile. Anything else fails the call: not known is no "no".
								if (isChordError(error, "forbidden") || isChordError(error, "gone")) return [];
								throw error;
							}
						}),
					);
					return found.flat();
				}, ctx);
			},
		};
	});
}
