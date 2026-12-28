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

/**
 * Counts the changes of a key, login or note: its value, title, places, machines, name for agents, and who may read it;
 * not its uses. The page gets it in one answer with what it shows and sends it back with what the owner does there. If it
 * moved since, nothing is done (`changed`): what they saw isn't what they would act on.
 */
const Rev = int({ min: 0 });

const KEY_ROW = {
	key: str(),
	rev: Rev,
	name: str(),
	about: str(),
	scope: Scope,
	/** The machines other than This device that commands with it may run on. */
	machines: arr(MachineId),
	savedAt: EpochMs,
	usedAt: int(),
};
/** A key as the owner's list shows it; `usedAt` is 0 until a command used it. */
export const KeyRow = obj(KEY_ROW);
export type KeyRow = Static<typeof KeyRow>;

/** A key with everybody a change of it touches: `readers`, the plugins that may read it, by title or name. */
export const WholeKey = obj({ ...KEY_ROW, readers: arr(str()) });
export type WholeKey = Static<typeof WholeKey>;

const KeyId = str({ min: 1, max: 100 });
const PluginId = str({ min: 1, max: 200 });
const About = str({ max: ABOUT_MAX });
// The server tidies and checks it (`rules.ts`), so that a refusal names the key; this only bounds what is read.
const Value = str({ max: 2 * VALUE_MAX });

/** Nothing was done: it isn't any more what the page showed (`Rev`). An answer and no error, so no caller misses it. */
const Changed = obj({ kind: oneOf("changed") });
/** What a save came to; `taken`: nothing was done, a key of that name is already used in one of those places. */
export const Saved = union([
	// With its count after it, for what the same page does next.
	obj({ kind: oneOf("saved"), key: str(), rev: Rev }),
	obj({ kind: oneOf("taken"), key: str() }),
	Changed,
]);
export type Saved = Static<typeof Saved>;

/**
 * How a request stands for its session: the nearest place its keys can be kept to (`null`: in no project), the key it
 * would use now, and with none, those of that name kept elsewhere. Places by id: the page names them, live.
 */
export const Standing = obj({
	place: union([WorkspaceId, nul()]),
	here: union([WholeKey, nul()]),
	others: arr(WholeKey),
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
		/** One key, with everybody who gets a new value of it. */
		look: method(obj({ key: KeyId }), WholeKey),
		/** Saves a key, and at once allows it on `machine` and for `plugin`, each only if given. */
		add: method(
			obj({
				name: KeyName,
				value: Value,
				about: About,
				scope: Scope,
				machine: opt(MachineId),
				plugin: opt(PluginId),
			}),
			Saved,
		),
		/** A new value, and one machine more if given. */
		replace: method(obj({ key: KeyId, rev: Rev, value: Value, machine: opt(MachineId) }), Saved),
		/** Changes what is given and keeps the rest. */
		change: method(obj({ key: KeyId, rev: Rev, about: opt(About), scope: opt(Scope) }), Saved),
		/** Allows the key in one place more (`null`: everywhere), on one machine and for one plugin, each only if given. */
		extend: method(
			obj({
				key: KeyId,
				rev: Rev,
				place: opt(union([WorkspaceId, nul()])),
				machine: opt(MachineId),
				plugin: opt(PluginId),
			}),
			Saved,
		),
		// What only takes back, or deletes, needs no `rev`: it gives nobody anything, whatever changed since.
		dropMachine: method(obj({ key: KeyId, machine: MachineId })),
		disallow: method(obj({ key: KeyId, plugin: PluginId })),
		remove: method(obj({ key: KeyId })),
		standing: method(obj({ name: KeyName, session: SessionId }), Standing),
		/** The plugins that asked for the key's name or may read it. */
		plugins: method(obj({ key: KeyId }), obj({ rev: Rev, uses: arr(PluginUse) })),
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

/** A login or a note as the owner's list shows it: nothing of its value. */
export const ItemRow = obj({
	key: str(),
	rev: Rev,
	kind: oneOf("login", "note"),
	title: str(),
	agents: Agents,
	savedAt: EpochMs,
	usedAt: int(),
});
export type ItemRow = Static<typeof ItemRow>;

/**
 * What a login's or a note's page starts with: whether agents could be given its password, and if it has a note.
 * `savedAt` names the text it is of: it moves with every change of that, and with nothing else.
 */
export const Opened = obj({
	savedAt: EpochMs,
	website: str(),
	username: str(),
	password: oneOf("ok", "none", "short", "unseen"),
	note: bool(),
});
export type Opened = Static<typeof Opened>;

/** What a form to change one starts with, all of one moment. The password isn't among it. */
export const FormStart = obj({
	rev: Rev,
	title: str(),
	agents: Agents,
	website: str(),
	username: str(),
	note: str(),
});
export type FormStart = Static<typeof FormStart>;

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
		form: method(obj({ key: KeyId }), FormStart),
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
		/** Without `password` that one stays. */
		change: method(
			obj({
				key: KeyId,
				rev: Rev,
				title: Title,
				website: Line,
				username: Line,
				password: opt(Password),
				note: Note,
			}),
			Saved,
		),
		/** Lets agents use a login as `name`, on This device. Without `scope` where stays, for one they may use already. */
		share: method(obj({ key: KeyId, rev: Rev, name: KeyName, scope: opt(Scope) }), Saved),
		/** Allows a login on one machine more. */
		allowMachine: method(obj({ key: KeyId, rev: Rev, machine: MachineId }), Saved),
		// As for the keys, these need no `rev`.
		dropMachine: method(obj({ key: KeyId, machine: MachineId })),
		/** Makes a login private again. */
		unshare: method(obj({ key: KeyId })),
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
