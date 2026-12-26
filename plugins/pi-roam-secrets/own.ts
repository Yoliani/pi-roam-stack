// What the plugin's own facets share: the owner's object, the only way to a value or a change, and the agents' one, which
// answers names and a command's output with the values hidden. A value is a method's argument or answer and never state:
// state is kept and copied.

import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { KeyName } from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";
import { ABOUT_MAX, PLACES_MAX, VALUE_MAX } from "./rules.ts";

/** Where a key may be used: in every session, or in those at or below one of its places. */
export const Scope = union([
	obj({ kind: oneOf("everywhere") }),
	obj({ kind: oneOf("places"), places: arr(WorkspaceId, { min: 1, max: PLACES_MAX }) }),
]);
export type Scope = Static<typeof Scope>;

export const EVERYWHERE: Scope = { kind: "everywhere" };

/** A key as the owner's list shows it; `usedAt` is 0 until a command used it. */
export const KeyRow = obj({
	key: str(),
	name: str(),
	about: str(),
	scope: Scope,
	/** Whether it may go to machines other than This device. */
	elsewhere: bool(),
	savedAt: EpochMs,
	usedAt: int(),
});
export type KeyRow = Static<typeof KeyRow>;

const KeyId = str({ min: 1, max: 100 });
const About = str({ max: ABOUT_MAX });
// The server tidies and checks it (`rules.ts`), so that a refusal names the key; this only bounds what is read.
const Value = str({ max: 2 * VALUE_MAX });

/** What a save came to; `taken`: nothing was done, a key of that name is already used in one of those places. */
export const Saved = union([obj({ kind: oneOf("saved"), key: str() }), obj({ kind: oneOf("taken"), key: str() })]);
export type Saved = Static<typeof Saved>;

/**
 * How a request stands for its session: the nearest place its keys can be kept to, the key it would use now, and
 * another key of that name used elsewhere.
 */
export const Standing = obj({
	place: union([obj({ workspace: WorkspaceId, name: str() }), nul()]),
	here: union([KeyRow, nul()]),
	other: union([KeyRow, nul()]),
});
export type Standing = Static<typeof Standing>;

/** The keys, for the owner alone. */
export const OwnKeys = secretsPlugin.remote("own", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { keys: listOf(KeyRow) },
	methods: {
		/** Loads the next page of `keys`. */
		more: method(),
		/** One value, decrypted now. */
		read: method(obj({ key: KeyId }), obj({ value: str() })),
		add: method(obj({ name: KeyName, value: Value, about: About, scope: Scope, elsewhere: bool() }), Saved),
		replace: method(obj({ key: KeyId, value: Value })),
		/** Changes what is given and keeps the rest. */
		change: method(obj({ key: KeyId, about: opt(About), scope: opt(Scope), elsewhere: opt(bool()) }), Saved),
		remove: method(obj({ key: KeyId })),
		standing: method(obj({ name: KeyName, session: SessionId }), Standing),
	},
});

/** A key as an agent sees it; `ready`: it may be used on the machine asked about. */
export const AgentKey = obj({ name: str(), about: str(), ready: bool() });

/** How a command ended: with its exit code, or stopped at its time limit. */
export const Ran = obj({
	exitCode: union([int(), nul()]),
	output: str(),
	/** Whether the output's beginning was left out. */
	cut: bool(),
	/** Why it did not end by itself or didn't start; absent when it did. */
	problem: opt(str()),
});
export type Ran = Static<typeof Ran>;

export const COMMAND_MAX = 100_000;
export const TIMEOUT_DEFAULT = 300;
export const TIMEOUT_MAX = 3600;

const At = obj({ machine: MachineId, folder: str({ min: 1, max: 4096 }) });

/** What a session's agents may do, for that session's worker: no value, nothing to change. */
export const AgentKeys = secretsPlugin.remote("agents", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** The keys the session may use, whether each may be used on `machine`, and who can save one. */
		look: method(obj({ machine: MachineId }), obj({ keys: arr(AgentKey), owner: PersonId, away: bool() })),
		/** Runs `command` with the keys named, in the session's place on a machine its agents may work on. */
		run: method(
			obj({
				at: At,
				command: str({ min: 1, max: COMMAND_MAX }),
				keys: arr(KeyName, { min: 1, max: 20 }),
				timeout: int({ min: 1, max: TIMEOUT_MAX }),
			}),
			Ran,
		),
	},
});
