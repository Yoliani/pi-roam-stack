// Captains' faces as images, for another plugin's server code, such as the server of a phone app. A page needs none of
// it: its own faces are drawn from what the row holds.
//
// It is a remote contract only a signed-in person is let in on, so no id of a person is ever passed: code that holds it
// for somebody asks with that person's own rights. Who asks declares it anew by its name (`edgardo.captains.faces`,
// version 1), member for member the same.

import {
	allow,
	arr,
	callerKeyOf,
	constant,
	deny,
	type FacetHost,
	invalid,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	Server,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { faceUrl } from "./faces.ts";
import { captainsPlugin } from "./plugin.ts";
import { CaptainStore } from "./store.ts";

/** The most captains asked about at once. */
const ASKED_MAX = 100;

export const Faces = captainsPlugin.remote("faces", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: {
		/**
		 * The faces of those of `captains` the person is let in on, in that order, each once: `image` is a `data:` address,
		 * `image/svg+xml` for a drawn face or an avatar, `image/webp`, `jpeg` or `png` for a picture of their own. Any
		 * other place, and one that is archived or gone, is left out.
		 */
		of: method(obj({ captains: arr(WorkspaceId) }), arr(obj({ captain: WorkspaceId, image: str() }))),
	},
});

/** Serves `Faces` on `host`. */
export function serveFaces(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Faces,
		(_params, principal, _admitted, self) => {
			const store = self.get(CaptainStore, {});
			const things = self.get(Things, {});
			// Admitted: a person.
			const callerKey = callerKeyOf({ kind: "person", person: (principal as { person: PersonId }).person });
			return {
				of: async ({ captains }, ctx) => {
					if (captains.length > ASKED_MAX)
						throw invalid("args", `captains: at most ${ASKED_MAX} captains can be asked about at once`);
					const found = await Promise.all(
						[...new Set(captains)].map(async (captain) => {
							const row = await store.of({ captain }, ctx);
							if (row === null) return [];
							const answer = await things.answerOf({ workspace: captain, thing: captain, callerKey }, ctx);
							if (answer === null || answer.ticks.length === 0) return [];
							return [{ captain, image: faceUrl(row.face, captain) }];
						}),
					);
					return found.flat();
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" ? allow({ person: principal.person }) : deny("captains: only a person"),
				),
		},
	);
}
