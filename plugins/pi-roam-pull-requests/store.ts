// The pull requests kept for sessions: linked by the agent that made them or by the owner, and those their branch had
// while their agent worked on it; and which of them are watched. The branch's own now is read from the folder the session works in.

import {
	and,
	arr,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { PullRef } from "./contract.ts";
import { pullsPlugin } from "./plugin.ts";
import { keyOf } from "./refs.ts";
import { Seen } from "./watch.ts";

const AT = { session: SessionId, ref: PullRef };

/** A watched pull request; `at`: when it began. */
export const WatchRow = obj({ ...AT, pull: str(), at: EpochMs, seen: Seen });
export type WatchRow = Static<typeof WatchRow>;

export const LinksStore = pullsPlugin.local("links-store", {
	version: 3,
	params: {},
	members: {
		/** The pull requests linked to `session`, and those its branches had, each newest first. */
		of: method(obj({ session: SessionId }), obj({ linked: arr(PullRef), worked: arr(PullRef) })),
		/** Links one; safe to repeat. */
		link: method(obj(AT)),
		/** Keeps one its branch has; safe to repeat. */
		keep: method(obj(AT)),
		/** Watches one from now on, and keeps it for the session. */
		watch: method(obj({ ...AT, seen: Seen })),
		/** Ends a watch; `at`: only the one begun then. */
		unwatch: method(obj({ ...AT, at: opt(EpochMs) })),
		/** The keys (`keyOf`) of those `session` watches. */
		watched: method(obj({ session: SessionId }), arr(str())),
		/** Every watch there is. */
		watches: method(obj({}), arr(WatchRow)),
		/** What the watch begun at `at` knows now; nothing when it ended meanwhile. */
		saw: method(obj({ ...AT, at: EpochMs, seen: Seen })),
		/** Drops one, linked, kept or watched. */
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

/** The pull requests whose news wake their session's agent. */
const Watches = pullsPlugin.table("watches", {
	version: 1,
	columns: {
		session: SessionId,
		pull: str(),
		ref: json(PullRef, { version: 1 }),
		at: EpochMs,
		seen: json(Seen, { version: 1 }),
	},
	key: ["session", "pull"],
	indexes: { by_time: ["at"] },
});

/** How many watches there may be: each is a request a minute. */
const WATCHES = 50;

export function serveLinks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LinksStore, (_params, self) => {
		const links = self.table(Links);
		const worked = self.table(Worked);
		const watches = self.table(Watches);
		const oldest = query(Watches).orderBy((c) => c.at, "asc");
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
			watch: ({ session, ref, seen }, ctx) =>
				self.tx(async (tx) => {
					const pull = keyOf(ref);
					if ((await tx.get(watches, { session, pull })) !== undefined) return null;
					if ((await tx.page(watches, oldest, WATCHES)).items.length >= WATCHES)
						throw invalid("args", `pulls: ${WATCHES} pull requests are watched already. Turn one off first.`);
					const at = epochNow();
					tx.put(watches, { session, pull, ref, at, seen });
					// Its branch may be left: the watch stays where it can be turned off.
					if (
						(await tx.get(links, { session, pull })) === undefined &&
						(await tx.get(worked, { session, pull })) === undefined
					)
						tx.put(worked, { session, pull, ref, at });
					return null;
				}, ctx),
			unwatch: ({ session, ref, at }, ctx) =>
				self.tx(async (tx) => {
					const key = { session, pull: keyOf(ref) };
					const row = await tx.get(watches, key);
					if (row !== undefined && (at === undefined || row.at === at))
						tx.deleteWhere(watches, (c) => and(eq(c.session, session), eq(c.pull, key.pull)));
					return null;
				}, ctx),
			watched: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						watches,
						query(Watches).where((c) => eq(c.session, session)),
						WATCHES,
					);
					return items.map(({ pull }) => pull);
				}, ctx),
			watches: (_args, ctx) => self.tx(async (tx) => [...(await tx.page(watches, oldest, WATCHES)).items], ctx),
			saw: ({ session, ref, at, seen }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(watches, { session, pull: keyOf(ref) });
					if (row?.at === at) tx.put(watches, { ...row, seen });
					return null;
				}, ctx),
			unlink: ({ session, ref }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					tx.deleteWhere(worked, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					tx.deleteWhere(watches, (c) => and(eq(c.session, session), eq(c.pull, keyOf(ref))));
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(links, (c) => eq(c.session, session));
					tx.deleteWhere(worked, (c) => eq(c.session, session));
					tx.deleteWhere(watches, (c) => eq(c.session, session));
					return null;
				}, ctx),
		};
	});
}
