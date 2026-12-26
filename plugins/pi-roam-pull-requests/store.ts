// The pull requests kept for sessions: linked by the agent that made them or by the owner, and those their branch had
// while their agent worked on it. The branch's own now is read from the folder the session works in.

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
	version: 2,
	params: {},
	members: {
		/** The pull requests linked to `session`, and those its branches had, each newest first. */
		of: method(obj({ session: SessionId }), obj({ linked: arr(PullRef), worked: arr(PullRef) })),
		/** Links one; safe to repeat. */
		link: method(obj(AT)),
		/** Keeps one its branch has; safe to repeat. */
		keep: method(obj(AT)),
		/** Drops one, linked or kept. */
		unlink: method(obj(AT)),
		/** Drops all of a session that is gone. */
		forget: method(obj({ session: SessionId })),
	},
});

/** How many of each a session shows, the last first. */
const LINKED = 20;
const WORKED = 10;

export const Links = pullsPlugin.table("links", {
	version: 1,
	columns: { session: SessionId, pull: str(), ref: json(PullRef, { version: 1 }), at: EpochMs },
	key: ["session", "pull"],
	indexes: { by_time: ["session", "at"] },
});

const Worked = pullsPlugin.table("worked", {
	version: 1,
	columns: { session: SessionId, pull: str(), ref: json(PullRef, { version: 1 }), at: EpochMs },
	key: ["session", "pull"],
	indexes: { by_time: ["session", "at"] },
});

export function serveLinks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LinksStore, (_params, self) => {
		const links = self.table(Links);
		const worked = self.table(Worked);
		return {
			of: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const linked = query(Links)
						.where((c) => eq(c.session, session))
						.orderBy((c) => c.at, "desc");
					const had = query(Worked)
						.where((c) => eq(c.session, session))
						.orderBy((c) => c.at, "desc");
					return {
						linked: (await tx.page(links, linked, LINKED)).items.map(({ ref }) => ref),
						worked: (await tx.page(worked, had, WORKED)).items.map(({ ref }) => ref),
					};
				}, ctx),
			link: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					const pull = keyOf(ref);
					if ((await tx.get(links, { session, pull })) === undefined)
						tx.put(links, { session, pull, ref, at: epochNow() });
					return null;
				}, ctx),
			keep: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					const pull = keyOf(ref);
					if ((await tx.get(worked, { session, pull })) === undefined)
						tx.put(worked, { session, pull, ref, at: epochNow() });
					return null;
				}, ctx),
			unlink: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					tx.deleteWhere(worked, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (c) => eq(c.session, session));
					tx.deleteWhere(worked, (c) => eq(c.session, session));
					return null;
				}, ctx),
		};
	});
}
