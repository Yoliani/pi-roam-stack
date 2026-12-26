// What the API keeps: its keys, the two switches, and which requests already started or sent something. Of a key it keeps
// the hash, never the key; of a request the hash of what was asked, never the words.

import {
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	lit,
	lt,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { KEYS_MAX, KeyRow, NewKey, Switches } from "./own.ts";
import { apiPlugin } from "./plugin.ts";

/** A key as stored: as the owners see it, and the hash of its text. */
const Stored = obj({ key: KeyRow, hash: str() });

/** A key as stored (see `Stored`). */
export type StoredKey = Static<typeof Stored>;

/** A request that starts or sends something: whose, by the id its sender chose, and the hash of what it asks. */
const Asked = obj({ key: str(), request: str(), print: str() });

/** How long a request's id is remembered, in ms: a repeat after that starts anew. */
export const REMEMBERED = 30 * 24 * 60 * 60_000;

/** The API's rows. It checks no caller: `ApiSettings` admits owners only, and the routes check the key. */
export const ApiStore = apiPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		keys: queries(KeyRow, { all: obj({}) }),
		switches: queries(Switches, { all: obj({}) }),
		now: method(obj({}), Switches),
		turn: method(obj({ on: union([bool(), nul()]), outside: union([bool(), nul()]) })),
		add: method(obj({ id: str(), hash: str(), person: PersonId, personName: str(), made: NewKey })),
		of: method(obj({ id: str() }), union([Stored, nul()])),
		used: method(obj({ id: str() })),
		revoke: method(obj({ id: str() })),
		remove: method(obj({ id: str() })),
		/** Takes the keys of persons who are gone, and what they asked for. */
		forget: method(obj({ persons: arr(PersonId) })),
		/**
		 * Writes down that a request is about to act, or says what is known of it: `other`: its id was used for something
		 * else; `session`: `""` while nothing says which session it made.
		 */
		ask: method(
			Asked,
			union([
				obj({ kind: lit("new") }),
				obj({ kind: lit("other") }),
				obj({ kind: lit("known"), session: str<SessionId | "">() }),
			]),
		),
		made: method(obj({ key: str(), request: str(), session: str<SessionId>() })),
		/** Forgets a request that made nothing, so it can be tried again. */
		unask: method(obj({ key: str(), request: str() })),
	},
});

const Keys = apiPlugin.table("keys", {
	version: 1,
	columns: {
		id: str(),
		hash: str(),
		name: str(),
		person: PersonId,
		personName: str(),
		send: bool(),
		start: bool(),
		projects: json(union([arr(WorkspaceId), nul()]), { version: 1 }),
		madeAt: EpochMs,
		// 0: none.
		expiresAt: EpochMs,
		usedAt: EpochMs,
		revokedAt: EpochMs,
	},
	key: ["id"],
	indexes: { person: ["person"] },
});

/** One row, `api`. */
const Turned = apiPlugin.table("switches", {
	version: 1,
	columns: { id: str(), on: bool(), outside: bool() },
	key: ["id"],
});

const Requests = apiPlugin.table("requests", {
	version: 1,
	columns: { key: str(), request: str(), print: str(), session: str<SessionId | "">(), at: EpochMs },
	key: ["key", "request"],
	indexes: { at: ["at"] },
});

const NEVER = 0 as EpochMs;
const orNull = (at: EpochMs): EpochMs | null => (at === NEVER ? null : at);

type KeyColumns = Omit<KeyRow, "expiresAt" | "usedAt" | "revokedAt"> & {
	readonly expiresAt: EpochMs;
	readonly usedAt: EpochMs;
	readonly revokedAt: EpochMs;
};

const SHOWN = [
	"id",
	"name",
	"person",
	"personName",
	"send",
	"start",
	"projects",
	"madeAt",
	"expiresAt",
	"usedAt",
	"revokedAt",
] as const;

/** A key's row as the owners see it: without its hash. */
function shown(row: KeyColumns): KeyRow {
	const { id, name, person, personName, send, start, projects, madeAt } = row;
	const times = {
		expiresAt: orNull(row.expiresAt),
		usedAt: orNull(row.usedAt),
		revokedAt: orNull(row.revokedAt),
	};
	return { id, name, person, personName, send, start, projects, madeAt, ...times };
}

/** Serves `ApiStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ApiStore, (_params, self) => {
		const keys = self.table(Keys);
		const turned = self.table(Turned);
		const requests = self.table(Requests);
		return {
			keys: self.queries(
				keys,
				{ map: shown, reads: SHOWN },
				// By the key: at most `KEYS_MAX` rows, which the page puts in its own order.
				{ all: (_args: object) => query(Keys).orderBy((row) => row.id, "asc") },
			),
			switches: self.queries(
				turned,
				{ map: ({ on, outside }) => ({ on, outside }), reads: ["on", "outside"] },
				{ all: (_args: object) => query(Turned).orderBy((row) => row.id, "asc") },
			),
			now: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(turned, { id: "api" });
					return { on: row?.on ?? false, outside: row?.outside ?? false };
				}, ctx),
			turn: ({ on, outside }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(turned, { id: "api" });
					tx.put(turned, {
						id: "api",
						on: on ?? row?.on ?? false,
						outside: outside ?? row?.outside ?? false,
					});
					return null;
				}, ctx),
			add: ({ id, hash, person, personName, made }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						keys,
						query(Keys).orderBy((row) => row.id, "asc"),
						KEYS_MAX,
					);
					if (items.length >= KEYS_MAX)
						throw invalid("args", `api: at most ${KEYS_MAX} keys`, { message: messages.message("tooManyKeys") });
					const { expiresAt, ...limits } = made;
					tx.put(keys, {
						...limits,
						id,
						hash,
						person,
						personName,
						madeAt: epochNow(),
						expiresAt: expiresAt ?? NEVER,
						usedAt: NEVER,
						revokedAt: NEVER,
					});
					return null;
				}, ctx),
			of: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(keys, { id });
					return row === undefined ? null : { key: shown(row), hash: row.hash };
				}, ctx),
			used: ({ id }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(keys, { id })) !== undefined) tx.update(keys, { id }, { usedAt: epochNow() });
					return null;
				}, ctx),
			revoke: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(keys, { id });
					if (row !== undefined && row.revokedAt === NEVER) tx.update(keys, { id }, { revokedAt: epochNow() });
					return null;
				}, ctx),
			remove: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(keys, { id });
					if (row === undefined) return null;
					if (row.revokedAt === NEVER) throw invalid("args", "api: revoke a key before you remove it");
					tx.delete(keys, { id });
					tx.deleteWhere(requests, (each) => eq(each.key, id));
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					for (const person of persons)
						for await (const { id } of tx.rows(
							keys,
							query(Keys).where((row) => eq(row.person, person)),
						)) {
							tx.delete(keys, { id });
							tx.deleteWhere(requests, (each) => eq(each.key, id));
						}
					return null;
				}, ctx),
			ask: ({ key, request, print }, ctx) =>
				self.tx(async (tx) => {
					const now = epochNow();
					const old = await tx.get(requests, { key, request });
					const kept = old !== undefined && old.at > now - REMEMBERED ? old : undefined;
					tx.deleteWhere(requests, (row) => lt(row.at, (now - REMEMBERED) as EpochMs));
					if (kept === undefined) {
						tx.put(requests, { key, request, print, session: "", at: now });
						return { kind: "new" } as const;
					}
					if (kept.print !== print) return { kind: "other" } as const;
					return { kind: "known", session: kept.session } as const;
				}, ctx),
			made: ({ key, request, session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(requests, { key, request })) !== undefined)
						tx.update(requests, { key, request }, { session });
					return null;
				}, ctx),
			unask: ({ key, request }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(requests, { key, request });
					return null;
				}, ctx),
		};
	});
}
