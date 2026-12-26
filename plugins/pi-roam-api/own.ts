// What the server and the page share: a key as the owners see it, the object they manage keys with, and the entry a
// message sent with a key is in a session's transcript.

import {
	arr,
	bool,
	EpochMs,
	method,
	nul,
	obj,
	PersonId,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { apiPlugin } from "./plugin.ts";

/** Where the API is on a Pi's address. */
export const API_PATH = apiPlugin.route("v1");

/** The most keys kept, revoked ones among them: the page shows them all. */
export const KEYS_MAX = 50;

/** The most projects a key can be limited to. */
export const PROJECTS_MAX = 50;

/** A key's name, at most this long. */
export const NAME_MAX = 80;

/** What a key may do and where. Reading is what every key may; `projects`: `null` is all of them, also later ones. */
const LIMITS = {
	send: bool(),
	start: bool(),
	projects: union([arr(WorkspaceId, { min: 1, max: PROJECTS_MAX }), nul()]),
};

/** A key as the owners see it: never its secret, nor the hash of it. */
export const KeyRow = obj({
	id: str(),
	name: str(),
	/** Whom it acts for: the owner who made it, by their name then. */
	person: PersonId,
	personName: str(),
	...LIMITS,
	madeAt: EpochMs,
	/** `null`: it has no end date, was never used, was not revoked. */
	expiresAt: union([EpochMs, nul()]),
	usedAt: union([EpochMs, nul()]),
	revokedAt: union([EpochMs, nul()]),
});

/** A key as the owners see it (see `KeyRow`). */
export type KeyRow = Static<typeof KeyRow>;

/** What a new key is made of. */
export const NewKey = obj({
	name: str({ min: 1, max: NAME_MAX }),
	...LIMITS,
	expiresAt: union([EpochMs, nul()]),
});

/** What a new key is made of (see `NewKey`). */
export type NewKey = Static<typeof NewKey>;

/** Whether the API answers at all, and whether also to requests that didn't come to this Pi's loopback address. */
export const Switches = obj({ on: bool(), outside: bool() });

/** The API's switches (see `Switches`). */
export type Switches = Static<typeof Switches>;

/** The keys and switches, for owners only. A key's secret is in `make`'s answer and nowhere else. */
export const ApiSettings = apiPlugin.remote("settings", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { switches: Switches, keys: arr(KeyRow) },
	methods: {
		turn: method(obj({ on: bool() })),
		open: method(obj({ outside: bool() })),
		make: method(NewKey, obj({ id: str(), key: str() })),
		revoke: method(obj({ id: str() })),
		/** Takes a revoked key off the list. */
		remove: method(obj({ id: str() })),
	},
});

/**
 * What a message sent with a key keeps: its id, by which its answer is asked for, its words, and the names of the key and
 * of the person it acts for, as they were then.
 */
export type SentData = {
	readonly message: string;
	readonly key: string;
	readonly person: string;
	readonly text: string;
};

/** A message sent with a key, in a session's transcript: its person's message, marked with the key. */
export const Sent = apiPlugin.entry<SentData>("sent");
