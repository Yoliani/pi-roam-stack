// Who a request is by. The API answers only while it is on, and to a request from outside this device only while that is
// allowed too; then the key decides: known, not revoked, not over, its maker still an owner, and within its rate. All of
// it is asked at each request, never remembered.

import { type Ctx, epochNow, type PiRoamPrincipal, type Reference, until } from "@earendil-works/pi-roam/v1";
import { callerKey, type HttpRequest, OwnerAccess, People } from "@earendil-works/pi-roam/v1/server";
import { Meter } from "./meter.ts";
import type { KeyRow } from "./own.ts";
import { Refusal } from "./refusal.ts";
import type { ApiStore } from "./store.ts";
import { bearer, tokenMatches } from "./token.ts";

/** What a key may do beside reading. */
export type Act = "send" | "start";

/** Whom a request acts as: the key, and its maker as they are now. */
export type Visitor = {
	readonly key: KeyRow;
	readonly person: Extract<PiRoamPrincipal, { kind: "person" }>;
};

/** A minute's most: requests of a key, those of them that start or send something, bad keys from one address. */
export const RATES = { requests: 300, work: 20, bad: 30 } as const;

/** The most requests of one key that wait for an answer at once. */
export const WAITS_MAX = 8;

/** The most that wait at once, of all keys together. */
export const ALL_WAITS_MAX = 40;

/** How old a key's last use may be before it is written again, in ms: a busy key isn't a write per request. */
const USED_EVERY = 60_000;

const BAD_KEY = "This key is not valid.";

/** The checks, with their counts; one per life of the routes. */
export type Guard = ReturnType<typeof guard>;

/** The checks over `store` (see the file's head). */
export function guard(store: Reference<typeof ApiStore>) {
	const requests = new Meter(RATES.requests);
	const work = new Meter(RATES.work);
	const bad = new Meter(RATES.bad);
	const waits = new Map<string, number>();

	/** The key `request` carries, checked; `root` is the server's. */
	const keyOf = async (request: HttpRequest, root: Ctx<PiRoamPrincipal>): Promise<KeyRow> => {
		const sent = bearer(request.headers.get("authorization"));
		const stored = sent === undefined ? null : await store.of({ id: sent.id }, root);
		if (sent === undefined || !tokenMatches(sent.token, stored?.hash) || stored === null) {
			if (!bad.take(request.remoteAddress ?? "")) throw tooMany(bad);
			if (request.headers.get("authorization") === null)
				throw new Refusal("no_key", "Send your key as `Authorization: Bearer <key>`.", CHALLENGE);
			throw new Refusal("bad_key", BAD_KEY, CHALLENGE);
		}
		// Only whoever has the whole key learns more about it.
		const { key } = stored;
		if (key.revokedAt !== null) throw new Refusal("key_revoked", "This key was revoked.", CHALLENGE);
		if (key.expiresAt !== null && key.expiresAt <= epochNow())
			throw new Refusal("key_expired", "This key's end date is over.", CHALLENGE);
		return key;
	};

	/** Whom `key` acts for, while they are still an owner. */
	const personOf = async (key: KeyRow, root: Ctx<PiRoamPrincipal>): Promise<Visitor["person"]> => {
		const named = await (await root.get(People, {})).named({ person: key.person }, root);
		const person = { kind: "person", person: key.person, name: named?.name ?? "" } as const;
		const access = await root.get(OwnerAccess, { callerKey: callerKey(person) });
		const owner = named !== null && (await until(access.owner, (now) => now !== undefined, root));
		if (!owner)
			throw new Refusal("maker_lost_access", "The person who made this key is no longer an owner of this Pi.");
		return person;
	};

	const check = async (request: HttpRequest, root: Ctx<PiRoamPrincipal>): Promise<Visitor> => {
		const { on, outside } = await store.now({}, root);
		// One answer for both, so a stranger outside learns nothing.
		if (!on || (request.provenance.kind !== "local" && !outside))
			throw new Refusal("not_found", "The API is off, or doesn't answer at this address.");
		const key = await keyOf(request, root);
		return { key, person: await personOf(key, root) };
	};

	return {
		/** Whom `request` acts as; refused otherwise. */
		enter: async (request: HttpRequest, root: Ctx<PiRoamPrincipal>): Promise<Visitor> => {
			const visitor = await check(request, root);
			const { id, usedAt } = visitor.key;
			if (!requests.take(id)) throw tooMany(requests);
			if (usedAt === null || usedAt < epochNow() - USED_EVERY) await store.used({ id }, root);
			return visitor;
		},
		/** Asks it all again, for an answer given long after its request came. */
		check,
		/** Refuses what `key` may not do, and more of it than a minute's most. */
		may: (key: KeyRow, act: Act): void => {
			if (!key[act]) throw new Refusal("not_allowed", `This key may not ${WORDS[act]}.`);
			if (!work.take(key.id)) throw tooMany(work);
		},
		/** Runs `act`, a wait of `key`'s, beside at most `WAITS_MAX` - 1 others of it. */
		waiting: async <T>(key: KeyRow, act: () => Promise<T>): Promise<T> => {
			const now = waits.get(key.id) ?? 0;
			if (now >= WAITS_MAX)
				throw new Refusal("too_many", `At most ${WAITS_MAX} requests of a key wait at once.`, {
					"Retry-After": "1",
				});
			const all = [...waits.values()].reduce((sum, each) => sum + each, 0);
			if (all >= ALL_WAITS_MAX)
				throw new Refusal("too_many", "Too many requests wait at once.", { "Retry-After": "1" });
			waits.set(key.id, now + 1);
			try {
				return await act();
			} finally {
				const left = (waits.get(key.id) ?? 1) - 1;
				if (left === 0) waits.delete(key.id);
				else waits.set(key.id, left);
			}
		},
	};
}

const WORDS: Record<Act, string> = { send: "send messages or stop sessions", start: "start sessions" };

const CHALLENGE = { "WWW-Authenticate": "Bearer" };

const tooMany = (meter: Meter) =>
	new Refusal("too_many", "Too many requests: wait a moment.", { "Retry-After": String(meter.wait()) });
