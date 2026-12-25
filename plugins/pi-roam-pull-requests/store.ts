// The pull requests linked to sessions: by the agent that made them, or by the owner. A session's branch's own is never
// stored: it is read from the folder the session works in.

import {
	and,
	arr,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { PullRef } from "./contract.ts";
import { pullsPlugin } from "./plugin.ts";
import { keyOf } from "./refs.ts";

const AT = { session: SessionId, ref: PullRef };

export const LinksStore = pullsPlugin.local("links-store", {
	version: 1,
	params: {},
	members: {
		/** The pull requests linked to `session`, newest first. */
		of: method(obj({ session: SessionId }), arr(PullRef)),
		/** Links one; safe to repeat. */
		link: method(obj(AT)),
		unlink: method(obj(AT)),
	},
});

const Links = pullsPlugin.table("links", {
	version: 1,
	columns: { session: SessionId, pull: str(), ref: json(PullRef, { version: 1 }), at: EpochMs },
	key: ["session", "pull"],
	indexes: { by_time: ["session", "at"] },
});

export function serveLinks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LinksStore, (_params, self) => {
		const links = self.table(Links);
		return {
			of: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const newest = query(Links)
						.where((c) => eq(c.session, session))
						.orderBy((c) => c.at, "desc");
					return (await tx.page(links, newest, 20)).items.map(({ ref }) => ref);
				}, ctx),
			link: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					const pull = keyOf(ref);
					if ((await tx.get(links, { session, pull })) === undefined)
						tx.put(links, { session, pull, ref, at: epochNow() });
					return null;
				}, ctx),
			unlink: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					return null;
				}, ctx),
		};
	});
}
