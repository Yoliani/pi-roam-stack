// Who was called where, and what goes out: every rule as a function on one stored state, so that a restart goes on where
// it stopped and a test needs no server. A seat is a guest in one chat, from its first call until it is sent away.

import {
	arr,
	bool,
	GroupId,
	int,
	nullable,
	obj,
	PersonId,
	SessionId,
	type Static,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AGENT, wakeText } from "./agent-text.ts";
import { type Line, May, SeatState, type Tag, Why } from "./contract.ts";

/** Calls of one guest in an hour: each is a run at xAI, which counts towards its usage there. */
export const WAKES_PER_HOUR = 30;
/** Calls agents may cause in a chat before a person writes there again. */
export const AGENT_CALLS = 3;
/** Answers to one call. */
export const ANSWERS_PER_CALL = 10;
const HOUR = 3_600_000;

export const Guest = obj({
	guest: ThingId,
	name: str(),
	about: str(),
	face: str(),
	may: May,
	/** It may write to the captains picked for it (`picks`). */
	writes: bool(),
	/** Who lifted the lock on what it writes: for the captains their own words direct, and no others. */
	lifters: arr(PersonId),
	/** The routine's address and key in the vault. Empty: none. */
	hook: str(),
	/** The fingerprint of its key for the door. Empty: it has none. */
	hash: str(),
	address: str(),
	/** When it was called in the last hour. */
	wakes: arr(int()),
	/** Only while a switch is on that needs a role: the person it is then, and the group holding the role at a place. */
	access: nullable(obj({ person: PersonId, group: GroupId, place: WorkspaceId })),
});
export type Guest = Static<typeof Guest>;

const Seat = obj({
	guest: ThingId,
	chat: SessionId,
	/** Off once sent away. The row stays, so that an old message read again doesn't call it back. */
	on: bool(),
	/** What the guest names this seat by. A new one each time it is called in anew. */
	pass: str(),
	/** The last entry it was told. */
	seen: int(),
	state: SeatState,
	why: Why,
	at: int(),
	/** What goes out with the call; kept only until it arrived. */
	wake: str(),
	/** Its calls, and its answers since the last. */
	turn: int(),
	said: int(),
	/** The chat's agent made the last call. */
	asked: bool(),
	/** Calls agents caused since a person last wrote. */
	streak: int(),
});
export type Seat = Static<typeof Seat>;

/** A guest's message to a captain that wasn't answered yet; `text` is what goes back to the guest with the answer. */
const Letter = obj({ letter: str(), text: str(), at: int() });

/** A captain a guest may write to, until that ends: then the row goes, and only a person can pick it again. */
const CaptainPick = obj({
	guest: ThingId,
	captain: WorkspaceId,
	/** The captain's chat as it was picked. Another one is another pick. */
	chat: SessionId,
	/** Who picked it: it stands only as long as their words direct the captain and they set up the guest. */
	by: PersonId,
	/** What the guest names the captain by. */
	pass: str(),
	/** When it wrote in the last hour. */
	sent: arr(int()),
	/** When an answer went out in the last day. */
	answered: arr(int()),
	open: arr(Letter),
	/** Whether the lock is lifted here, by whom, and by which lifting: each new one has another id. */
	lift: nullable(obj({ id: str(), by: PersonId })),
});
export type CaptainPick = Static<typeof CaptainPick>;

export const State = obj({ guests: arr(Guest), seats: arr(Seat), port: int(), picks: arr(CaptainPick) });
export type State = Static<typeof State>;

export const nobody = (): State => ({ guests: [], seats: [], port: 8807, picks: [] });

/** The state as version 1 stored it: no guest could write to a captain. */
type StateV1 = Omit<State, "guests" | "picks"> & { readonly guests: readonly Omit<Guest, "writes" | "lifters">[] };
export const fromV1 = (old: unknown): State => {
	// Cast: version 1's own schema checked it as it was stored.
	const { guests, ...rest } = old as StateV1;
	return { ...rest, guests: guests.map((guest) => ({ ...guest, writes: false, lifters: [] })), picks: [] };
};

export const guestOf = (state: State, guest: ThingId) => state.guests.find((each) => each.guest === guest);
export const seatOf = (state: State, guest: ThingId, chat: SessionId) =>
	state.seats.find((seat) => seat.guest === guest && seat.chat === chat);

/** Whether a name can be given: one guest per name, and none is called as the chat's agent. */
export const nameTaken = ({ guests }: State, name: string, except: ThingId | "") =>
	name.toLowerCase() === AGENT.toLowerCase() ||
	guests.some((each) => each.guest !== except && each.name.toLowerCase() === name.toLowerCase());

type News = { readonly lines: readonly Line[]; readonly tags: readonly Tag[]; readonly settled: boolean };

/**
 * News from a chat. Its tags are allowed ones: who may call was asked before. `settled`: its agent is done, so what was
 * said can go to those who read along.
 */
export function heard(
	state: State,
	chat: SessionId,
	{ lines, tags, settled }: News,
	now: number,
	newPass: () => string,
): void {
	const fresh = (line: Line, seat: Seat) => line.entry > seat.seen;
	for (const seat of state.seats)
		if (seat.chat === chat && lines.some((line) => line.by === "person" && fresh(line, seat))) seat.streak = 0;
	for (const tag of tags) {
		const guest = guestOf(state, tag.guest);
		const line = lines.find(({ entry }) => entry === tag.entry);
		if (guest === undefined || line === undefined || (tag.by === null && !guest.may.agents)) continue;
		let seat = seatOf(state, tag.guest, chat);
		if (seat !== undefined && tag.entry <= seat.seen) continue;
		if (seat === undefined) {
			seat = { ...EMPTY, guest: tag.guest, chat };
			state.seats.push(seat);
			seat = state.seats.at(-1)!;
		}
		const inChat = state.seats.filter((each) => each.chat === chat);
		if (tag.by === null && inChat.reduce((sum, each) => sum + each.streak, 0) >= AGENT_CALLS) {
			// Not called, and said so where a person sees it.
			if (seat.on) Object.assign(seat, { state: "failed", why: "loop", at: now, wake: "" });
			seat.seen = tag.entry;
			continue;
		}
		if (!seat.on) Object.assign(seat, { on: true, pass: newPass(), turn: 0 });
		const before = tag.before.filter(({ entry }) => entry < tag.entry);
		call(guest, seat, wakeText({ guest: guest.name, pass: seat.pass, line, before }), now);
		seat.asked = tag.by === null;
		if (tag.by === null) seat.streak++;
		seat.seen = tag.entry;
	}
	if (!settled) return;
	const last = Math.max(0, ...lines.map(({ entry }) => entry));
	for (const seat of state.seats) {
		if (seat.chat !== chat || !seat.on) continue;
		const guest = guestOf(state, seat.guest);
		const news = lines.filter((line) => fresh(line, seat));
		seat.seen = Math.max(seat.seen, last);
		// Only what a person wrote calls it again; what agents said since goes along.
		if (!guest?.may.along || !news.some(({ by }) => by === "person")) continue;
		call(guest, seat, wakeText({ guest: guest.name, pass: seat.pass, news }), now);
		seat.asked = false;
	}
}

const EMPTY: Omit<Seat, "guest" | "chat"> = {
	on: false,
	pass: "",
	seen: 0,
	state: "calling",
	why: "none",
	at: 0,
	wake: "",
	turn: 0,
	said: 0,
	asked: false,
	streak: 0,
};

/** Puts a call on its way, unless the guest was called too often in the last hour. */
function call(guest: Guest, seat: Seat, wake: string, now: number): void {
	const allowed = countWake(guest, now);
	Object.assign(seat, { state: allowed ? "calling" : "failed", why: allowed ? "none" : "limit", at: now, wake });
	seat.turn++;
	seat.said = 0;
}

/** Counts a call; `false` when the hour is full. */
export function countWake(guest: Guest, now: number): boolean {
	guest.wakes = guest.wakes.filter((at) => at > now - HOUR);
	if (guest.wakes.length >= WAKES_PER_HOUR) return false;
	guest.wakes.push(now);
	return true;
}

/** Calls again with what didn't arrive. */
export function again(state: State, guest: ThingId, chat: SessionId, now: number): void {
	const seat = seatOf(state, guest, chat);
	const found = guestOf(state, guest);
	if (seat?.on && found !== undefined && seat.state === "failed" && seat.wake !== "")
		call(found, seat, seat.wake, now);
}

/** What became of call `turn`: `none`, it arrived and a run began there. */
export function called(
	state: State,
	{ guest, chat, turn }: Pick<Seat, "guest" | "chat" | "turn">,
	why: Why,
	now: number,
) {
	const seat = seatOf(state, guest, chat);
	// Answered already, called anew or sent away meanwhile.
	if (seat === undefined || seat.turn !== turn || seat.state !== "calling") return;
	Object.assign(seat, { state: why === "none" ? "working" : "failed", why, at: now });
	if (why === "none") seat.wake = "";
}

/** The seat a guest may write to with `pass`; its own only. */
export const seatFor = (state: State, guest: ThingId, pass: string) =>
	pass === "" ? undefined : state.seats.find((seat) => seat.on && seat.guest === guest && seat.pass === pass);

/** Counts an answer; `false` when there were enough to this call. */
export function said(seat: Seat, now: number): boolean {
	if (seat.said >= ANSWERS_PER_CALL) return false;
	seat.said++;
	Object.assign(seat, { state: "answered", why: "none", at: now, wake: "" });
	return true;
}

/** Takes an answer back that didn't get into the chat, so that it can be sent again. */
export function unsaid(state: State, guest: ThingId, pass: string, turn: number): void {
	const seat = seatFor(state, guest, pass);
	if (seat === undefined || seat.turn !== turn || seat.said === 0) return;
	seat.said--;
	if (seat.said === 0) seat.state = "working";
}

export function leave(state: State, guest: ThingId, chat: SessionId): void {
	const seat = seatOf(state, guest, chat);
	if (seat !== undefined) Object.assign(seat, { ...EMPTY, seen: seat.seen, streak: seat.streak });
}

export function forgetGuest(state: State, guest: ThingId): void {
	state.guests = state.guests.filter((each) => each.guest !== guest);
	state.seats = state.seats.filter((each) => each.guest !== guest);
	state.picks = state.picks.filter((each) => each.guest !== guest);
}

export function forgetChat(state: State, chat: SessionId): void {
	state.seats = state.seats.filter((each) => each.chat !== chat);
	state.picks = state.picks.filter((each) => each.chat !== chat);
}
