// What a guest writes to a captain, and the one answer that goes back: every limit as a function on the stored state, as
// in `state.ts`. Whether a pick still stands is asked elsewhere (`server/captains.ts`); here it is there or it isn't.

import type { PersonId, SessionId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { cut } from "./agent-text.ts";
import { type CaptainPick, countWake, guestOf, type State } from "./state.ts";

/** Messages of one guest in an hour, to all its captains; and to one captain, from all guests. */
export const LETTERS_PER_GUEST = 10;
export const LETTERS_PER_CAPTAIN = 20;
/** Answers of a captain to a guest before a person writes in its chat again, or a day has passed. */
export const ANSWERS_IN_A_ROW = 3;
/** How long a message can be answered. */
export const LETTER_LASTS = 24 * 3_600_000;
const HOUR = 3_600_000;
/** The newest messages kept for an answer, and how much of each goes back with it. */
const OPEN_MAX = 20;
const ECHO_MAX = 2_000;

export const pickOf = (state: State, guest: ThingId, captain: WorkspaceId) =>
	state.picks.find((pick) => pick.guest === guest && pick.captain === captain);

/** Whether some guest may write into this chat. */
export const isWrittenTo = ({ guests, picks }: State, chat: SessionId) =>
	picks.some((pick) => pick.chat === chat && guests.some(({ guest, writes }) => writes && guest === pick.guest));

/** The captain a guest names with `pass`; only while its switch is on. */
export const pickFor = (state: State, guest: ThingId, pass: string) =>
	guestOf(state, guest)?.writes ? state.picks.find((pick) => pick.guest === guest && pick.pass === pass) : undefined;

export function endPick(state: State, { guest, captain, pass }: Readonly<CaptainPick>): void {
	// By its pass: one picked anew meanwhile stays.
	state.picks = state.picks.filter((each) => each.guest !== guest || each.captain !== captain || each.pass !== pass);
}

const lately = (times: readonly number[], since: number) => times.filter((at) => at > since);

export type Sent = "sent" | "gone" | "guest full" | "captain full";

/** Counts a message and keeps it for its answer. */
export function send(
	state: State,
	{ guest, pass, letter, text }: { guest: ThingId; pass: string; letter: string; text: string },
	now: number,
): Sent {
	const pick = pickFor(state, guest, pass);
	if (pick === undefined) return "gone";
	for (const each of state.picks) each.sent = lately(each.sent, now - HOUR);
	const count = (picks: readonly CaptainPick[]) => picks.reduce((sum, { sent }) => sum + sent.length, 0);
	if (count(state.picks.filter((each) => each.guest === guest)) >= LETTERS_PER_GUEST) return "guest full";
	if (count(state.picks.filter((each) => each.captain === pick.captain)) >= LETTERS_PER_CAPTAIN) return "captain full";
	pick.sent.push(now);
	const open = pick.open.filter(({ at }) => at > now - LETTER_LASTS);
	pick.open = [...open, { letter, text: cut(text, ECHO_MAX), at: now }].slice(-OPEN_MAX);
	return "sent";
}

/** Takes back a message that didn't get into the captain's chat. */
export function unsend(state: State, letter: string, at: number): void {
	const pick = state.picks.find(({ open }) => open.some((each) => each.letter === letter));
	if (pick === undefined) return;
	pick.open = pick.open.filter((each) => each.letter !== letter);
	const index = pick.sent.indexOf(at);
	if (index >= 0) pick.sent.splice(index, 1);
}

/** The pick a message in `chat` came by, while it can be answered. */
export const letterIn = (state: State, chat: SessionId, letter: string, now: number) =>
	state.picks.find(
		(pick) =>
			pick.chat === chat &&
			pickFor(state, pick.guest, pick.pass) !== undefined &&
			pick.open.some((each) => each.letter === letter && each.at > now - LETTER_LASTS),
	);

export type Answered = { readonly guest: ThingId; readonly text: string; readonly at: number };

/**
 * Takes a message for its one answer. `personAt`: when a person last wrote in that chat, 0 for not in the last day.
 * `row`: there were enough answers since; `limit`: the guest was called often enough in this hour.
 */
export function answer(
	state: State,
	{ chat, letter, personAt }: { chat: SessionId; letter: string; personAt: number },
	now: number,
): Answered | "gone" | "row" | "limit" {
	const pick = letterIn(state, chat, letter, now);
	const guest = pick === undefined ? undefined : guestOf(state, pick.guest);
	const found = pick?.open.find((each) => each.letter === letter);
	if (pick === undefined || guest === undefined || found === undefined) return "gone";
	pick.answered = lately(pick.answered, now - LETTER_LASTS);
	if (lately(pick.answered, personAt).length >= ANSWERS_IN_A_ROW) return "row";
	if (!countWake(guest, now)) return "limit";
	const taken = { guest: pick.guest, text: found.text, at: found.at };
	pick.answered.push(now);
	pick.open = pick.open.filter((each) => each.letter !== letter);
	return taken;
}

/** Opens a message again whose answer didn't reach the guest. */
export function unanswer(state: State, pass: string, letter: string, { text, at }: Answered, now: number): void {
	const pick = state.picks.find((each) => each.pass === pass);
	if (pick === undefined) return;
	const index = pick.answered.indexOf(now);
	if (index >= 0) pick.answered.splice(index, 1);
	pick.open.push({ letter, text, at });
}

/** Lifts the lock of guest `guest` for `by`, at those of its captains whose chats are `chats`: those `by` directs. */
export function lift(
	state: State,
	guest: ThingId,
	by: PersonId,
	chats: readonly SessionId[],
	newId: () => string,
): void {
	const found = guestOf(state, guest);
	if (!found?.writes) return;
	if (!found.lifters.includes(by)) found.lifters.push(by);
	for (const pick of state.picks)
		if (pick.guest === guest && pick.lift === null && chats.includes(pick.chat)) pick.lift = { id: newId(), by };
}

/** Puts the lock back, whoever lifted it. */
export function lock(state: State, guest: ThingId): void {
	const found = guestOf(state, guest);
	if (found !== undefined) found.lifters = [];
	for (const pick of state.picks) if (pick.guest === guest) pick.lift = null;
}

/** Ends one lifting, for good. With their last one, whoever lifted it is none who does. */
export function endLift(state: State, id: string): void {
	const pick = state.picks.find((each) => each.lift?.id === id);
	const by = pick?.lift?.by;
	if (pick === undefined || by === undefined) return;
	pick.lift = null;
	const guest = guestOf(state, pick.guest);
	if (guest !== undefined && !state.picks.some((each) => each.guest === pick.guest && each.lift?.by === by))
		guest.lifters = guest.lifters.filter((each) => each !== by);
}
