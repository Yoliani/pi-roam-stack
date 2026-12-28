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
import { ABOUT_MAX, LINE_MAX, NOTE_MAX, PASSWORD_MAX, PLACES_MAX, TITLE_MAX, VALUE_MAX } from "./rules.ts";

/** Where a key may be used: in every session, or in those at or below one of its places. */
export const Scope = union([
	obj({ kind: oneOf("everywhere") }),
	obj({ kind: oneOf("places"), places: arr(WorkspaceId, { min: 1, max: PLACES_MAX }) }),
]);
export type Scope = Static<typeof Scope>;

export const EVERYWHERE: Scope = { kind: "everywhere" };

/** `scope` with `place` in it too; `null`: everywhere. */
export function widened(scope: Scope, place: WorkspaceId | null): Scope {
	if (place === null || scope.kind === "everywhere") return EVERYWHERE;
	return { kind: "places", places: [...new Set([...scope.places, place])] };
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
	new Set(a).size === new Set(b).size && a.every((each) => b.includes(each));

/** Whether both say the same places, in whichever order. */
export function sameScope(a: Scope, b: Scope): boolean {
	return a.kind === "places" && b.kind === "places" ? sameSet(a.places, b.places) : a.kind === b.kind;
}

/** A key as the owner's list shows it; `usedAt` is 0 until a command used it. */
export const KeyRow = obj({
	key: str(),
	name: str(),
	about: str(),
	scope: Scope,
	/** The machines other than This device that commands with it may run on. */
	machines: arr(MachineId),
	savedAt: EpochMs,
	usedAt: int(),
});
export type KeyRow = Static<typeof KeyRow>;

const KeyId = str({ min: 1, max: 100 });
const PluginId = str({ min: 1, max: 200 });
const About = str({ max: ABOUT_MAX });
// The server tidies and checks it (`rules.ts`), so that a refusal names the key; this only bounds what is read.
const Value = str({ max: 2 * VALUE_MAX });

/** What a save came to; `taken`: nothing was done, a key of that name is already used in one of those places. */
export const Saved = union([obj({ kind: oneOf("saved"), key: str() }), obj({ kind: oneOf("taken"), key: str() })]);
export type Saved = Static<typeof Saved>;

/**
 * How a request stands for its session: the nearest place its keys can be kept to (`null`: in no project), the key it
 * would use now, and with none, those of that name kept elsewhere. Places by id: the page names them, live.
 */
export const Standing = obj({
	place: union([WorkspaceId, nul()]),
	here: union([KeyRow, nul()]),
	others: arr(KeyRow),
});
export type Standing = Static<typeof Standing>;

/** A plugin and one key: whether it may read it, its own words why it wants to, and when it last did (0: not yet). */
export const PluginUse = obj({
	plugin: str(),
	/** Its title; `null` while it isn't installed. */
	title: union([str(), nul()]),
	why: str(),
	allowed: bool(),
	readAt: int(),
});
export type PluginUse = Static<typeof PluginUse>;

/** What Secrets noted of a plugin's card, and how that stands: the keys as for a session's request. */
export const PluginAsk = obj({ plugin: str(), title: str(), name: str(), standing: Standing });
export type PluginAsk = Static<typeof PluginAsk>;

/** The keys, for the owner alone. */
export const OwnKeys = secretsPlugin.remote("own", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { keys: listOf(KeyRow) },
	methods: {
		/** One value, decrypted now. */
		read: method(obj({ key: KeyId }), obj({ value: str() })),
		add: method(obj({ name: KeyName, value: Value, about: About, scope: Scope, machine: opt(MachineId) }), Saved),
		/** `seen`, here and below: where the page said the key may be used. If that changed since, nothing is done. */
		replace: method(obj({ key: KeyId, value: Value, seen: Scope })),
		/** Changes what is given and keeps the rest. */
		change: method(obj({ key: KeyId, about: opt(About), scope: opt(Scope) }), Saved),
		/** Allows the key in one place more (`null`: everywhere) and on one machine more, each only if given. */
		extend: method(
			obj({ key: KeyId, seen: Scope, place: opt(union([WorkspaceId, nul()])), machine: opt(MachineId) }),
			Saved,
		),
		/** Takes back one machine. */
		dropMachine: method(obj({ key: KeyId, machine: MachineId })),
		remove: method(obj({ key: KeyId })),
		standing: method(obj({ name: KeyName, session: SessionId }), Standing),
		/** The plugins that asked for the key's name or may read it. */
		plugins: method(obj({ key: KeyId }), arr(PluginUse)),
		allow: method(obj({ key: KeyId, plugin: PluginId, seen: Scope })),
		disallow: method(obj({ key: KeyId, plugin: PluginId })),
		/** What a plugin's card is about; `null`: Secrets didn't make it, or the owner said no to the plugin since. */
		asked: method(obj({ ask: str({ min: 1, max: 100 }) }), union([PluginAsk, nul()])),
	},
});

/** What of a login or a note is encrypted, all in one value. A note has only `note`, its text. */
export const Parts = obj({ website: str(), username: str(), password: str(), note: str() });
export type Parts = Static<typeof Parts>;
export const Part = oneOf("website", "username", "password", "note");
export type Part = Static<typeof Part>;

/** How agents may use a login; `null`: it is private, as every note is. */
export const Agents = union([obj({ name: str(), scope: Scope, machines: arr(MachineId) }), nul()]);
export type Agents = Static<typeof Agents>;

/** Whether both allow the same. */
export function sameAgents(a: Agents, b: Agents): boolean {
	if (a === null || b === null) return a === b;
	return a.name === b.name && sameScope(a.scope, b.scope) && sameSet(a.machines, b.machines);
}

/** A login or a note as the owner's list shows it: nothing of its value. */
export const ItemRow = obj({
	key: str(),
	kind: oneOf("login", "note"),
	title: str(),
	agents: Agents,
	savedAt: EpochMs,
	usedAt: int(),
});
export type ItemRow = Static<typeof ItemRow>;

/** What a login's or a note's page starts with: whether agents could be given its password, and if it has a note. */
export const Opened = obj({
	website: str(),
	username: str(),
	password: oneOf("ok", "none", "short", "unseen"),
	note: bool(),
});
export type Opened = Static<typeof Opened>;

const Line = str({ max: LINE_MAX });
const Title = str({ min: 1, max: TITLE_MAX });
const Password = str({ max: PASSWORD_MAX });
const Note = str({ max: NOTE_MAX });

/** The logins and notes, for the owner alone. An object of its own: the keys' never answers any of it. */
export const OwnItems = secretsPlugin.remote("own-items", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { items: listOf(ItemRow) },
	methods: {
		/** One part, decrypted now. */
		read: method(obj({ key: KeyId, part: Part }), obj({ value: str() })),
		/** What its page starts with. */
		open: method(obj({ key: KeyId }), Opened),
		/** What a form to change it starts with. The password isn't among it. */
		form: method(obj({ key: KeyId }), obj({ website: str(), username: str(), note: str() })),
		add: method(
			obj({
				kind: oneOf("login", "note"),
				title: Title,
				website: Line,
				username: Line,
				password: Password,
				note: Note,
			}),
			obj({ key: str() }),
		),
		/**
		 * Changes it if it is still as saved at `seen`, and agents may still use it as `agents` says: a new password goes
		 * to nobody the form didn't show. Without `password` that one stays.
		 */
		change: method(
			obj({
				key: KeyId,
				seen: EpochMs,
				agents: Agents,
				title: Title,
				website: Line,
				username: Line,
				password: opt(Password),
				note: Note,
			}),
		),
		/**
		 * Lets agents use a login as `name` where `scope` says, on This device. One they may use already changes; without
		 * `scope` where stays. `was` is the name it had for them on the page (`null`: private): if that changed since,
		 * nothing is done.
		 */
		share: method(obj({ key: KeyId, was: union([KeyName, nul()]), name: KeyName, scope: opt(Scope) }), Saved),
		/** Makes a login private again. */
		unshare: method(obj({ key: KeyId })),
		/** Allows a login on one more machine, or takes that back. */
		allowMachine: method(obj({ key: KeyId, machine: MachineId, on: bool() })),
		remove: method(obj({ key: KeyId })),
	},
});

/**
 * A key as an agent sees it; `ready`: it may be used on the machine asked about. `gives`, for a login alone: the
 * variables a command gets for it, instead of one of its name.
 */
export const AgentKey = obj({ name: str(), about: str(), ready: bool(), gives: opt(arr(str())) });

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
