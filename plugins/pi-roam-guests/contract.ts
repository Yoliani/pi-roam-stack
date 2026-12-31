// What the server, the page and a chat's worker share. A guest is a thing with a name and a face; it is no person and has
// no role. No secret is in any state: only whether there is one.

import {
	arr,
	bool,
	editor,
	int,
	method,
	nul,
	nullable,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { messages } from "./messages.ts";
import { guestsPlugin } from "./plugin.ts";

/** One word, so "@Name" in an answer names exactly one guest. */
export const NAME = /^[\p{L}\p{N}_-]{1,32}$/u;
const GuestName = str({ min: 1, max: 32 });
const About = str({ max: 80 });
/** A small picture as a data URL, empty for none. */
const Face = str({ max: 40_000, pattern: "^(data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/=]*)?$" });
export const FACE_SIZE = 96;

/** What a guest may do beyond answering where it was called. All off at first; the server checks each. */
export const May = obj({
	/** It is told what is said later in a chat it was called into. */
	along: bool(),
	/** Agents in a chat may call it. */
	agents: bool(),
	/** It lists, reads and writes in the chats of its project. */
	chats: bool(),
	/** It starts chats in its project. */
	start: bool(),
	/** It answers questions that wait for people in the Inbox. */
	inbox: bool(),
});
export type May = Static<typeof May>;
export const MAY_NOTHING: May = { along: false, agents: false, chats: false, start: false, inbox: false };
/** Those that need a role in its project. */
export const WIDE = ["chats", "start", "inbox"] as const;

/** Why something about a guest didn't work, as a code the page has words for. Never an address or an error's text. */
export const Why = oneOf(
	"none",
	"own",
	"cut",
	"noHook",
	"private",
	"network",
	"key",
	"gone",
	"busy",
	"status",
	"limit",
	"loop",
	"noAddress",
	"noDoor",
	"elsewhere",
	"noKey",
	"wrongKey",
	"noVisit",
	"skipped",
);
export type Why = Static<typeof Why>;

const Step = obj({ state: oneOf("waiting", "running", "ok", "failed"), why: Why });
export type Step = Static<typeof Step>;
/** The last test, a step per part that can be wrong. */
export const Test = obj({ address: Step, wake: Step, key: Step });
export type Test = Static<typeof Test>;

const CONFIGURE = [
	"call",
	"may",
	"hooked",
	"keyed",
	"address",
	"port",
	"door",
	"test",
	"introduce",
	"setMay",
	"setHook",
	"setAddress",
	"setPort",
	"newKey",
	"runTest",
] as const;

const GuestKindV1 = guestsPlugin.thing("guest", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		handle: str(),
		about: str(),
		face: str(),
		may: May,
		/** Its routine's address and key are in the vault. */
		hooked: bool(),
		/** It has a key for the door. */
		keyed: bool(),
		/** Where the door is reached from outside, without `/mcp`. */
		address: str(),
		port: int(),
		door: oneOf("closed", "open", "taken"),
		test: nullable(Test),
	},
	methods: {
		introduce: method(obj({ handle: opt(GuestName), about: opt(About), face: opt(Face) }), nul()),
		setMay: method(May, nul()),
		setHook: method(obj({ url: str({ max: 500 }), key: str({ max: 500 }) }), nul()),
		setAddress: method(obj({ address: str({ max: 500 }) }), nul()),
		/** Also tries again to open the door there. */
		setPort: method(obj({ port: int({ min: 1024, max: 65_535 }) }), nul()),
		/** Replaces the one before, which stops working at once. The only time a key is answered. */
		newKey: method(obj({}), obj({ key: str() })),
		runTest: method(obj({}), nul()),
	},
	ticks: {
		call: {
			label: messages.message("tickCall"),
			for: "people",
			gives: ["handle", "about", "face"],
			atLeast: participant,
		},
		// An Admin's: it decides what leaves this Pi and to whom. Whoever makes a guest is its Admin.
		configure: {
			label: messages.message("tickConfigure"),
			for: "people",
			gives: CONFIGURE,
		},
	},
	input: obj({ handle: GuestName }),
});

/** A captain as somebody setting up a guest sees it. */
const Choice = obj({
	captain: WorkspaceId,
	/** Empty for one another person picked: whoever sees it may only take it back. */
	name: str(),
	about: str(),
	picked: bool(),
	/** The lock is lifted here. */
	lifted: bool(),
	/** Its model is a harness: while the lock is on, no message gets there. */
	harness: bool(),
});
export type Choice = Static<typeof Choice>;

/** Version 2: a guest writes to captains a person picked for it. */
export const GuestKind = GuestKindV1.evolve((e) =>
	e
		.addState("writes", bool())
		/** The captains picked, while that lasts. */
		.addState("picks", arr(WorkspaceId))
		/** Whether somebody lifted the lock: from the next message on, at the captains their own words direct. */
		.addState("lifted", bool())
		/** On: for everybody, at once. Off: for the captains the caller directs, those picked and those they pick later. */
		.addMethod("setLock", obj({ on: bool() }), nul())
		/** Off also takes back every pick, and puts the lock on. */
		.addMethod("setWrites", obj({ on: bool() }), nul())
		/** Those the caller may pick, and those picked. `null`: no Captains here that says whose words direct one. */
		.addMethod("captains", obj({}), nullable(arr(Choice)))
		.addMethod("pick", obj({ captain: WorkspaceId, on: bool() }), nul())
		.changeTick("configure", {
			label: messages.message("tickConfigure"),
			gives: [...CONFIGURE, "writes", "picks", "lifted", "setLock", "setWrites", "captains", "pick"],
		}),
);

export const GuestMention = defineMentionType(guestsPlugin.id("guest"), obj({ guest: ThingId }));

/** What a guest said in a chat, as its entry keeps it. */
export const GuestPost = guestsPlugin.entry<{ guest: ThingId; text: string }>("post");

/**
 * A guest's message in a captain's chat, which gets a turn for it. `lift`: the lifting of the lock it came under, empty
 * for a locked one. It is kept here so that its run stays what it was, whatever becomes of the pick.
 */
export const GuestLetter = guestsPlugin.entry<{ guest: ThingId; text: string; captain: WorkspaceId; lift: string }>(
	"letter",
);

/** What a captain answered a guest, as it went out. No agent reads it: the captain wrote it. */
export const LetterAnswer = guestsPlugin.entry<{ guest: ThingId; name: string; text: string }>("letter-answer");

/** Something said in a chat; `entry` is its place there. */
export const Line = obj({
	entry: int(),
	who: str(),
	text: str(),
	by: oneOf("person", "pi", "agent", "guest"),
});
export type Line = Static<typeof Line>;

/** A guest named in a message: by a person, or by the chat's agent (`null`). `before`: the exchange before it. */
export const Tag = obj({ entry: int(), guest: ThingId, by: nullable(PersonId), before: arr(Line) });
export type Tag = Static<typeof Tag>;

/** The server, for a chat's own worker. */
export const Hub = guestsPlugin.remote("hub", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	/** Whether this is the chat of a captain some guest may write to. */
	state: { written: bool() },
	methods: {
		/** Sends the captain's one answer to message `letter` out; `why` it didn't go. `personAt`: when a person last wrote. */
		answer: method(
			obj({ letter: str(), text: str(), personAt: int() }),
			obj({ guest: ThingId, name: str(), why: str() }),
		),
		/**
		 * Whether a run in this chat may do more than read and answer: one of `people`, who wrote in it, directs the
		 * captain, or every guest's message in it came under a lifting that still stands.
		 */
		isOpen: method(obj({ captain: WorkspaceId, lifts: arr(str()), people: arr(PersonId) }), bool()),
		/** The guests an agent here may call, and up to where the chat was told already (`null`: nobody is here). */
		here: method(
			obj({}),
			obj({ guests: arr(obj({ guest: ThingId, name: str(), about: str() })), seen: nullable(int()) }),
		),
		/** `settled`: its agent is done for now. */
		heard: method(obj({ lines: arr(Line), tags: arr(Tag), settled: bool() }), nul()),
	},
});

/** The server's way into a chat. */
export const ChatWorker = guestsPlugin.remote("chat-worker", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		/** The last things said, before `before`. */
		page: method(obj({ before: opt(int()) }), arr(Line)),
		/** `turn`: the chat's agent called the guest, so it gets a turn for the answer. Else it reads it with its next. */
		post: method(obj({ guest: ThingId, name: str(), text: str(), request: str(), turn: bool() }), nul()),
		/** Puts a guest's message `letter` to this captain in, and wakes it: once per `letter`. */
		letter: method(
			obj({ guest: ThingId, name: str(), text: str(), letter: str(), captain: WorkspaceId, lift: str() }),
			nul(),
		),
	},
});

const Faced = obj({ guest: ThingId, name: str(), about: str(), face: str() });
export type Faced = Static<typeof Faced>;

/** The guests the person on the page may call. */
export const Callable = guestsPlugin.remote("callable", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { guests: arr(Faced) },
	methods: {
		/** Looks again: access can change without any guest changing. */
		look: method(obj({}), nul()),
	},
});

/** `answered`: it is here and may still write. */
export const SeatState = oneOf("calling", "working", "answered", "failed");

/** The guests called into a chat, for the people who may write in it. */
export const Seats = guestsPlugin.remote("seats", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		seats: arr(
			obj({
				guest: ThingId,
				name: str(),
				face: str(),
				state: SeatState,
				why: Why,
				/** When that state began. */
				at: int(),
				along: bool(),
			}),
		),
		/** Those that may write to the captain whose chat this is. */
		writers: arr(obj({ guest: ThingId, name: str(), face: str() })),
	},
	methods: {
		leave: method(obj({ guest: ThingId }), nul()),
		again: method(obj({ guest: ThingId }), nul()),
		/** Ends that. Everybody who may write here can. */
		stop: method(obj({ guest: ThingId }), nul()),
	},
});
