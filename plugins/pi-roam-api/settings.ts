// The keys and switches as an owner manages them on the page. Admitted while the caller has the owner flag, live; every
// other person, an agent and the server are refused, so no session's agent can make itself a key.

import { type FacetHost, forbidden, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";
import { ApiSettings, KEYS_MAX } from "./own.ts";
import { ApiStore } from "./store.ts";
import { newToken } from "./token.ts";

const OFF = { on: false, outside: false } as const;

/** Serves `ApiSettings` on `host`. */
export function serveSettings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ApiSettings,
		(_params, _principal, _admitted, self) => {
			const store = self.get(ApiStore, {});
			const keys = self.liveQuery(store.keys.all, {}, { first: KEYS_MAX });
			const switches = self.liveQuery(store.switches.all, {}, { first: 1 });
			return {
				keys: self.derive([keys], ([{ rows }]) => [...rows]),
				switches: self.derive([switches], ([{ rows }]) => rows[0] ?? OFF),
				turn: ({ on }, ctx) => store.turn({ on, outside: null }, ctx),
				open: ({ outside }, ctx) => store.turn({ on: null, outside }, ctx),
				make: async (asked, ctx) => {
					const owner = ctx.principal;
					if (owner?.kind !== "person") throw forbidden("api: only an owner makes keys");
					const name = asked.name.trim();
					if (name === "")
						throw invalid("args", "api: a key has a name", { message: messages.message("needsName") });
					if (asked.expiresAt !== null && asked.expiresAt <= Date.now())
						throw invalid("args", "api: the end date is over", { message: messages.message("endPast") });
					const { id, token, hash } = newToken();
					const by = { person: owner.person, personName: owner.name };
					await store.add({ id, hash, ...by, made: { ...asked, name } }, ctx);
					return { id, key: token };
				},
				revoke: ({ id }, ctx) => store.revoke({ id }, ctx),
				remove: ({ id }, ctx) => store.remove({ id }, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
