// The one place where guests, their seats and the door come together. It keeps the state, sends the calls, opens the door
// while a guest has a key, lets each in by its key and runs the test. What it logs never holds an address or a key.

import { createHash } from "node:crypto";
import {
	arr,
	bool,
	int,
	invalid,
	method,
	nul,
	obj,
	oneOf,
	PersonId,
	reportError,
	SessionId,
	sleep,
	str,
	ThingId,
	untilAborted,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { hashToken, matchesHash, newToken, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { ANSWER, ANSWER_MAX, answerText, CAPTAINS, TELL, testText } from "../agent-text.ts";
import { ChatWorker, Line, MAY_NOTHING, May, type Step, Tag, Test, type Why, WIDE } from "../contract.ts";
import {
	answer as answerLetter,
	endLift,
	endPick,
	letterIn,
	lift,
	lock,
	pickFor,
	pickOf,
	send,
	unanswer,
	unsend,
} from "../letters.ts";
import { messages } from "../messages.ts";
import { type GuestsContext, type GuestsHost, guestsPlugin } from "../plugin.ts";
import {
	again,
	type CaptainPick,
	called,
	countWake,
	forgetChat,
	forgetGuest,
	fromV1,
	type Guest,
	guestOf,
	heard,
	leave,
	nameTaken,
	nobody,
	type Seat,
	State,
	said,
	seatFor,
	seatOf,
	unsaid,
} from "../state.ts";
import { admit, dismiss, dropGroup, isLive, livesIn, placeOf } from "./access.ts";
import { captainsHere, directedBy, isHarness, standing } from "./captains.ts";
import { openDoor } from "./door.ts";
import type { Reply, Visit } from "./mcp.ts";
import { type Hook, knock, publicUrl, ring } from "./reach.ts";
import { type Tool, toolsFor, WIDE_TOOLS } from "./tools.ts";

const ALL = "all";
/** How long a test waits for the bot to come. */
const TEST_MS = 5 * 60_000;
/** How often it is asked whether each captain a guest may write to still is one it may. */
const LOOK_MS = 10_000;
const NO_CAPTAIN = `No such captain, or not open to you any more. ${CAPTAINS} lists those you may write to`;
const NOT_THERE = "Pi Roam couldn't do that now. Try again in a minute";

export const Stored = guestsPlugin.document("guests", {
	version: 2,
	migrate: fromV1,
	keyed: true,
	persist: true,
	schema: State,
	initial: nobody,
	checkpointWhen: (_state, _ops, { deltasSinceBase }) => deltasSinceBase >= 64,
});

const Which = obj({ guest: ThingId });
const Where = obj({ guest: ThingId, chat: SessionId });

export const Desk = guestsPlugin.local("desk", {
	version: 2,
	params: {},
	members: {
		known: State,
		door: oneOf("closed", "open", "taken"),
		tests: arr(obj({ guest: ThingId, test: Test })),
		add: method(obj({ guest: ThingId, name: str() }), nul()),
		remove: method(Which, nul()),
		introduce: method(obj({ guest: ThingId, name: str(), about: str(), face: str() }), nul()),
		/** Trusted: who may give it more was asked before (`server.ts`). */
		setMay: method(obj({ guest: ThingId, may: May }), nul()),
		setHook: method(obj({ guest: ThingId, url: str(), key: str() }), nul()),
		setAddress: method(obj({ guest: ThingId, address: str() }), nul()),
		setPort: method(obj({ port: int() }), nul()),
		newKey: method(Which, obj({ key: str() })),
		runTest: method(Which, nul()),
		heard: method(obj({ chat: SessionId, lines: arr(Line), tags: arr(Tag), settled: bool() }), nul()),
		leave: method(Where, nul()),
		again: method(Where, nul()),
		forgetChat: method(obj({ chat: SessionId }), nul()),
		setWrites: method(obj({ guest: ThingId, on: bool() }), nul()),
		/** Trusted: that `by`'s words direct this captain was asked before (`server.ts`). */
		pick: method(obj({ guest: ThingId, captain: WorkspaceId, chat: SessionId, by: PersonId }), nul()),
		unpick: method(obj({ guest: ThingId, captain: WorkspaceId }), nul()),
		/** Trusted: `by` sets the guest up. Which captains their words direct is asked here. */
		setLock: method(obj({ guest: ThingId, on: bool(), by: PersonId }), nul()),
		/** Whether a run in `chat` in which guests wrote is locked no more (`chat/lock.ts`). */
		isOpen: method(obj({ chat: SessionId, captain: WorkspaceId, lifts: arr(str()), people: arr(PersonId) }), bool()),
		/** A captain's answer to a guest's message in `chat`; `why` it didn't go out, for the captain. */
		answerLetter: method(
			obj({ chat: SessionId, letter: str(), text: str(), personAt: int() }),
			obj({ guest: ThingId, name: str(), why: str() }),
		),
	},
});

const refuse = (why: string, message: ReturnType<typeof messages.message>) =>
	invalid("args", `guests: ${why}`, { message });
const isWide = (may: May) => WIDE.some((each) => may[each]);
const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

export function serveDesk(host: GuestsHost): void {
	host.serve(Desk, (_params, self) => {
		const documents = self.document(Stored);
		const state = documents.at(ALL);
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const door = self.writable<"closed" | "open" | "taken">("closed");
		const tests = self.writable<{ guest: ThingId; test: Test }[]>([]);
		let live: GuestsContext | undefined;

		const asRoot = <T>(act: (root: GuestsContext) => Promise<T>, ctx: GuestsContext) =>
			runtime.value.host.root(act, ctx);
		const known = (guest: ThingId): Guest => {
			const found = guestOf(state.value, guest);
			if (found === undefined) throw invalid("args", "guests: this guest is gone");
			return found;
		};
		/** Every change of the state; what it leaves to be sent goes out after it. */
		async function change<T>(edit: (draft: State) => T, ctx: GuestsContext): Promise<T> {
			let answer!: T;
			await documents.change(
				ALL,
				(draft) => {
					// Cast: a draft is written like the state.
					answer = edit(draft as State);
				},
				ctx,
			);
			sendCalls();
			return answer;
		}
		const edit = (guest: ThingId, next: Partial<Guest>, ctx: GuestsContext) =>
			change((draft) => {
				const found = guestOf(draft, guest);
				if (found !== undefined) Object.assign(found, next);
				return null;
			}, ctx);

		/** One change of roles after another, so that none is left behind. */
		let roles: Promise<unknown> = Promise.resolve();
		function inTurn<T>(act: () => Promise<T>): Promise<T> {
			const next = roles.then(act, act);
			roles = next.catch(() => {});
			return next;
		}

		// The calls: each goes out once, and what became of it is kept.

		const sending = new Set<string>();
		function sendCalls(): void {
			const ctx = live;
			if (ctx === undefined) return;
			for (const { guest, chat, turn, pass, state: now, wake } of state.value.seats) {
				const name = `${pass}:${turn}`;
				if (now !== "calling" || sending.has(name)) continue;
				sending.add(name);
				void callOut(guest, name, wake, ctx)
					.then((why) => change((draft) => called(draft, { guest, chat, turn }, why, Date.now()), ctx))
					.catch((error: unknown) => {
						if (!ctx.abortSignal?.aborted) reportError("guests: a call", error, ctx);
					})
					.finally(() => sending.delete(name));
			}
		}
		async function callOut(guest: ThingId, name: string, text: string, ctx: GuestsContext): Promise<Why> {
			const hook = guestOf(state.value, guest)?.hook ?? "";
			if (hook === "") return "noHook";
			try {
				const read = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as Hook;
				const held = await withSecret(secrets, { thing: guest, token: hook }, read, ctx);
				return await ring(held, sha(name), text);
			} catch (error) {
				if (!ctx.abortSignal?.aborted) reportError("guests: a call", error, ctx);
				return "own";
			}
		}

		// The door: open while some guest has a key.

		let close: (() => Promise<void>) | undefined;
		let openAt = 0;
		let work = Promise.resolve();
		async function settleDoor(anew: boolean): Promise<void> {
			const { guests, port } = state.value;
			const wanted = live !== undefined && guests.some(({ hash }) => hash !== "") ? port : 0;
			if (wanted === openAt && !anew) return;
			await close?.();
			close = undefined;
			openAt = wanted;
			if (live === undefined) return;
			if (wanted === 0) return door.set("closed");
			const failed = (error: unknown) => reportError("guests: the door", error);
			try {
				close = await openDoor(wanted, { enter, failed });
				door.set("open");
			} catch {
				door.set("taken");
			}
		}
		const queueDoor = (anew = false) => {
			work = work.then(() => settleDoor(anew)).catch((error: unknown) => reportError("guests: the door", error));
			return work;
		};
		self.on(state, () => void queueDoor());

		/** Whose key it is. Every guest's is compared, so that the time it takes says nothing. */
		function enter(key: string): { readonly guest: string; readonly visit: Visit } | undefined {
			const found = state.value.guests.filter(({ hash }) => hash !== "" && matchesHash(key, hash))[0];
			if (found === undefined) {
				for (const test of running.values()) {
					if (key === test.mark) test.knocked = true;
					else test.stranger = true;
				}
				return undefined;
			}
			const { guest, may } = found;
			const writes = found.writes && captainsHere(runtime.value);
			return { guest, visit: { tools: toolsFor(may, writes), run: (tool, args) => run(guest, tool, args) } };
		}
		async function run(id: ThingId, { name }: Tool, args: Readonly<Record<string, unknown>>): Promise<Reply> {
			const ctx = live;
			if (ctx === undefined) return { error: NOT_THERE };
			try {
				if (name === ANSWER) return await answer(id, String(args.call), String(args.text).trim(), ctx);
				if (name === CAPTAINS) return await captainsOf(id, ctx);
				if (name === TELL) return await tell(id, String(args.captain), String(args.text).trim(), ctx);
				return await wide(id, name, args, ctx);
			} catch (error) {
				if (!ctx.abortSignal?.aborted) reportError("guests: a visit", error, ctx);
				return { error: NOT_THERE };
			}
		}

		async function answer(guest: ThingId, pass: string, text: string, ctx: GuestsContext): Promise<Reply> {
			const test = running.get(guest);
			if (test !== undefined && pass === test.pass) {
				test.came();
				return { text: "The test passed. Nothing more to do" };
			}
			const seat = seatFor(state.value, guest, pass);
			if (seat === undefined)
				return { error: "This call is over: you were sent away, or it isn't yours. Don't try again" };
			const { chat, turn } = seat;
			if (!(await asRoot((root) => isLive(placeOf(chat), root), ctx))) return { error: "That chat is closed" };
			// Counted first: two at once don't both take the last one. The first answer to its own agent's call gets a turn.
			const counted = await change((draft) => {
				const now = seatFor(draft, guest, pass);
				if (now === undefined) return "gone";
				const turn = now.asked && now.said === 0;
				return said(now, Date.now()) ? (turn ? "turn" : "no turn") : "full";
			}, ctx);
			if (counted === "gone") return { error: "You were sent away" };
			if (counted === "full") return { error: "Enough answers to this call. Wait until you are called again" };
			try {
				await post(guest, chat, text, `${pass}:${turn}:${sha(text)}`, counted === "turn", ctx);
			} catch (error) {
				await change((draft) => unsaid(draft, guest, pass, turn), ctx);
				throw error;
			}
			return { text: "Your answer is in the chat" };
		}
		const post = (
			guest: ThingId,
			chat: SessionId,
			text: string,
			request: string,
			turn: boolean,
			ctx: GuestsContext,
		) =>
			asRoot(async (root) => {
				const { name } = known(guest);
				const there = await root.get(ChatWorker, { session: chat });
				await there.post({ guest, name, text, request: `${guestsPlugin.name}:${request}`, turn }, root);
			}, ctx);

		// What a guest writes to a captain, and what comes back. Each time it is asked anew whether that may still be.

		const end = (pick: Readonly<CaptainPick>, ctx: GuestsContext) =>
			change((draft) => {
				endPick(draft, pick);
				return null;
			}, ctx);
		async function stands(pick: Readonly<CaptainPick>, ctx: GuestsContext) {
			const now = await asRoot((root) => standing(pick, runtime.value, root), ctx);
			if (now === "ended") await end(pick, ctx);
			return now;
		}
		/** The lifting of the lock at this captain, if it still stands; one that doesn't ends for good. Not known: none. */
		async function liftOf(pick: Readonly<CaptainPick>, ctx: GuestsContext): Promise<string> {
			if (pick.lift === null) return "";
			const { id, by } = pick.lift;
			const now = await asRoot((root) => standing({ ...pick, by }, runtime.value, root), ctx);
			if (now === "ended") await change((draft) => endLift(draft, id), ctx);
			return typeof now === "string" ? "" : id;
		}
		async function isOpen(
			{
				chat,
				captain,
				lifts,
				people,
			}: { chat: SessionId; captain: WorkspaceId; lifts: string[]; people: PersonId[] },
			ctx: GuestsContext,
		): Promise<boolean> {
			for (const person of people) {
				// A guest with a role in its project is a person there too: its words open nothing.
				if (state.value.guests.some(({ access }) => access?.person === person)) continue;
				const directed = await asRoot((root) => directedBy(person, [captain], runtime.value, root), ctx);
				if (directed?.some((each) => each.captain === captain && each.session === chat)) return true;
			}
			for (const id of new Set(lifts)) {
				const pick = state.value.picks.find((each) => each.chat === chat && each.lift?.id === id);
				if (id === "" || pick === undefined || (await liftOf(pick, ctx)) !== id) return false;
			}
			return lifts.length > 0;
		}
		/** Ends what may no longer be, also while nobody writes: a captain that comes back later isn't picked any more. */
		async function lookAfter(ctx: GuestsContext): Promise<void> {
			for (;;) {
				for (const pick of state.value.picks)
					await Promise.all([stands(pick, ctx), liftOf(pick, ctx)]).catch((error: unknown) => {
						if (!ctx.abortSignal?.aborted) reportError("guests: a captain could not be looked at", error, ctx);
					});
				await sleep(LOOK_MS, ctx);
			}
		}
		async function captainsOf(guest: ThingId, ctx: GuestsContext): Promise<Reply> {
			const lines: string[] = [];
			for (const pick of state.value.picks.filter((each) => each.guest === guest)) {
				const now = await stands(pick, ctx);
				if (typeof now === "string") continue;
				lines.push(`${pick.pass} ${now.name}${now.about && `: ${now.about}`}`.replace(/\s+/g, " "));
			}
			return { text: lines.join("\n") || "None" };
		}
		async function tell(guest: ThingId, pass: string, text: string, ctx: GuestsContext): Promise<Reply> {
			const pick = pickFor(state.value, guest, pass);
			if (pick === undefined) return { error: NO_CAPTAIN };
			const now = await stands(pick, ctx);
			if (now === "ended") return { error: NO_CAPTAIN };
			if (now === "unknown") return { error: NOT_THERE };
			const { chat, captain } = pick;
			const lifted = await liftOf(pick, ctx);
			if (lifted === "") {
				const holdsNothing = await asRoot((root) => isHarness(chat, root), ctx);
				if (holdsNothing === undefined) return { error: NOT_THERE };
				if (holdsNothing)
					return { error: "This captain takes no messages from you now. Your person can see why in Pi" };
			}
			const letter = uuidv7();
			const at = Date.now();
			const counted = await change((draft) => send(draft, { guest, pass, letter, text }, at), ctx);
			if (counted === "gone") return { error: NO_CAPTAIN };
			if (counted !== "sent") return { error: "Enough messages for this hour. Don't try again before the next one" };
			// Put back on since it was looked at: this one is locked.
			const under = pickFor(state.value, guest, pass)?.lift?.id === lifted ? lifted : "";
			try {
				await asRoot(async (root) => {
					const there = await root.get(ChatWorker, { session: chat });
					await there.letter({ guest, name: known(guest).name, text, letter, captain, lift: under }, root);
				}, ctx);
			} catch (error) {
				await change((draft) => unsend(draft, letter, at), ctx);
				throw error;
			}
			return { text: "The captain has it. If it answers, you are called with the answer; don't wait or ask again" };
		}
		async function answerTo(
			{ chat, letter, text, personAt }: { chat: SessionId; letter: string; text: string; personAt: number },
			ctx: GuestsContext,
		) {
			const gone = {
				guest: "" as ThingId,
				name: "",
				why: "This message can't be answered: it was answered, is older than a day, or its guest may no longer write to you.",
			};
			const pick = letterIn(state.value, chat, letter, Date.now());
			if (pick === undefined) return gone;
			const now = await stands(pick, ctx);
			if (now === "ended") return gone;
			const { guest, pass } = pick;
			const { name } = known(guest);
			const refused = (why: string) => ({ guest, name, why });
			if (now === "unknown")
				return refused("Pi can't tell now whether it may still be answered. Try again in a minute.");
			const at = Date.now();
			const taken = await change((draft) => answerLetter(draft, { chat, letter, personAt }, at), ctx);
			if (taken === "gone") return gone;
			if (taken === "row")
				return refused(
					`Nothing went out: ${name} got enough answers in a row. The next one goes once a person has written in this chat, or a day later. Tell your person if it matters.`,
				);
			if (taken === "limit") return refused(`Nothing went out: ${name} was called often enough in this hour.`);
			const why = await callOut(guest, `${letter}:${at}`, answerText(name, now.name, pass, taken.text, text), ctx);
			if (why === "none") return refused("");
			await change((draft) => unanswer(draft, pass, letter, taken, at), ctx);
			return refused(`It didn't reach ${name} (${why}). Tell your person: Test in its settings says what is wrong.`);
		}

		/** A tool that needs a role, as the person the guest is where it lives now. */
		async function wide(id: ThingId, name: string, args: Readonly<Record<string, unknown>>, ctx: GuestsContext) {
			const act = Object.hasOwn(WIDE_TOOLS, name) ? WIDE_TOOLS[name] : undefined;
			const guest = await inTurn(() => asRoot((root) => followMove(id, root), ctx));
			if (act === undefined || guest.access === null) return { error: "Switched off" };
			const { access } = guest;
			const principal = { kind: "person", person: access.person, name: guest.name } as const;
			const write = (chat: SessionId, text: string) => post(id, chat, text, `${id}:${uuidv7()}`, false, ctx);
			return asRoot(
				(root) =>
					runtime.value.host.root((own) => act({ guest: { ...guest, access }, root, own, write }, args), root, {
						principal,
					}),
				ctx,
			);
		}
		/** Its role follows its settings to another project, before it can be used there or still here. */
		async function followMove(id: ThingId, root: GuestsContext): Promise<Guest> {
			const guest = known(id);
			if (guest.access === null || (await livesIn(id, root)) === guest.access.place) return guest;
			// The person stays: only its role moves. Until the new one is there, it has none.
			await dropGroup(guest.access.group, root);
			const access = await admit(guest, root);
			await edit(id, { access }, root);
			return { ...guest, access };
		}

		// The test: each part on its own, so that it says which one fails.

		type Running = {
			mark: string;
			pass: string;
			knocked: boolean;
			stranger: boolean;
			came: () => void;
			stop: () => void;
		};
		const running = new Map<ThingId, Running>();
		const step = (now: Step["state"], why: Why = "none"): Step => ({ state: now, why });
		const show = (guest: ThingId, next: Partial<Test>) => {
			const before = tests.value.find((each) => each.guest === guest)?.test ?? NOT_YET;
			tests.set([...tests.value.filter((each) => each.guest !== guest), { guest, test: { ...before, ...next } }]);
		};
		async function test(guest: ThingId, ctx: GuestsContext): Promise<void> {
			running.get(guest)?.stop();
			const came = Promise.withResolvers<"came" | "late" | "stopped">();
			const timer = setTimeout(() => came.resolve("late"), TEST_MS);
			timer.unref();
			const now: Running = {
				mark: `test_${newToken()}`,
				pass: `test-${newToken()}`,
				knocked: false,
				stranger: false,
				came: () => came.resolve("came"),
				stop: () => came.resolve("stopped"),
			};
			running.set(guest, now);
			const { address, hash } = known(guest);
			const shown = (next: Partial<Test>) => {
				if (running.get(guest) === now) show(guest, next);
			};
			shown({ address: step("running"), wake: step("waiting"), key: step("waiting") });
			const addressWhy = await addressFails(address, now);
			shown({ address: addressWhy === "none" ? step("ok") : step("failed", addressWhy), wake: step("running") });
			const allowed = await change((draft) => {
				const found = guestOf(draft, guest);
				return found !== undefined && countWake(found, Date.now());
			}, ctx);
			now.stranger = false;
			const wakeWhy = allowed ? await callOut(guest, now.pass, testText(now.pass), ctx) : "limit";
			shown({ wake: wakeWhy === "none" ? step("ok") : step("failed", wakeWhy) });
			if (hash === "") shown({ key: step("failed", "noKey") });
			else if (wakeWhy !== "none") shown({ key: step("failed", "skipped") });
			else {
				shown({ key: step("running") });
				const how = await came.promise;
				shown({ key: how === "came" ? step("ok") : step("failed", now.stranger ? "wrongKey" : "noVisit") });
			}
			clearTimeout(timer);
			if (running.get(guest) === now) running.delete(guest);
		}
		async function addressFails(address: string, now: Running): Promise<Why> {
			if (address === "") return "noAddress";
			if (door.value !== "open") return "noDoor";
			const why = await knock(address, now.mark);
			return why !== "none" ? why : now.knocked ? "none" : "elsewhere";
		}

		self.onLive(async (ctx) => {
			live = ctx;
			// Cut off in the middle of a call: whether it arrived isn't known, so a person decides.
			await change((draft) => {
				for (const seat of draft.seats as Seat[])
					if (seat.state === "calling") Object.assign(seat, { state: "failed", why: "cut", at: Date.now() });
			}, ctx);
			void queueDoor();
			void lookAfter(ctx).catch((error: unknown) => {
				if (!ctx.abortSignal?.aborted) reportError("guests: the captains are not looked after", error, ctx);
			});
			try {
				await untilAborted(ctx);
			} finally {
				live = undefined;
				for (const each of running.values()) each.stop();
				await queueDoor();
			}
		});

		return {
			known: state,
			door: self.derive([door], ([now]) => now),
			tests: self.derive([tests], ([now]) => now),
			add: ({ guest, name }, ctx) =>
				change((draft) => {
					if (nameTaken(draft, name, "")) throw refuse("name taken", messages.message("nameTaken", name));
					const empty = { about: "", face: "", hook: "", hash: "", address: "", wakes: [], access: null };
					draft.guests.push({ guest, name, may: MAY_NOTHING, writes: false, lifters: [], ...empty });
					return null;
				}, ctx),
			remove: async ({ guest }, ctx) => {
				running.get(guest)?.stop();
				const found = guestOf(state.value, guest);
				// First the key: from here on it opens nothing.
				await change((draft) => forgetGuest(draft, guest), ctx);
				tests.set(tests.value.filter((each) => each.guest !== guest));
				await asRoot((root) => dismiss({ guest, access: found?.access ?? null }, root), ctx);
				return null;
			},
			introduce: async ({ guest, name, about, face }, ctx) => {
				await change((draft) => {
					if (nameTaken(draft, name, guest)) throw refuse("name taken", messages.message("nameTaken", name));
					const found = guestOf(draft, guest);
					if (found !== undefined) Object.assign(found, { name, about, face });
				}, ctx);
				return null;
			},
			setMay: ({ guest, may }, ctx) =>
				inTurn(async () => {
					const before = known(guest);
					// Off is off at once; on only once the role is there.
					if (!isWide(may)) {
						await edit(guest, { may, access: null }, ctx);
						if (before.access !== null) await asRoot((root) => dismiss(before, root), ctx);
					} else {
						const access = before.access ?? (await asRoot((root) => admit(before, root), ctx));
						await edit(guest, { may, access }, ctx);
					}
					return null;
				}),
			setHook: async ({ guest, url, key }, ctx) => {
				const before = known(guest);
				const target = publicUrl(url);
				if (target === undefined) throw refuse("no public https address", messages.message("wrongHook"));
				// The whole header, as xAI's page also copies it.
				const plain = key.trim().replace(/^(Authorization:\s*)?Bearer\s+/i, "");
				if (!/^[!-~]+$/.test(plain)) throw refuse("no key", messages.message("wrongHookKey"));
				const value = new TextEncoder().encode(JSON.stringify({ url: target.href, key: plain } satisfies Hook));
				const hook = await secrets.put({ thing: guest, value }, ctx);
				await edit(guest, { hook }, ctx);
				if (before.hook !== "") await secrets.remove({ thing: guest, token: before.hook }, ctx);
				return null;
			},
			setAddress: async ({ guest, address }, ctx) => {
				known(guest);
				const url = address.trim() === "" ? undefined : publicUrl(address);
				if (url === undefined && address.trim() !== "")
					throw refuse("no public https address", messages.message("wrongAddress"));
				const plain =
					url === undefined ? "" : `${url.origin}${url.pathname}`.replace(/\/+$/, "").replace(/\/mcp$/, "");
				return edit(guest, { address: plain }, ctx);
			},
			setPort: async ({ port }, ctx) => {
				await change((draft) => {
					draft.port = port;
				}, ctx);
				await queueDoor(true);
				return null;
			},
			newKey: async ({ guest }, ctx) => {
				known(guest);
				const key = `pi_guest_${newToken()}`;
				await edit(guest, { hash: hashToken(key) }, ctx);
				return { key };
			},
			runTest: async ({ guest }) => {
				const ctx = live;
				known(guest);
				if (ctx === undefined) throw invalid("args", "guests: not running");
				void test(guest, ctx).catch((error: unknown) => reportError("guests: a test", error, ctx));
				return null;
			},
			heard: async ({ chat, ...news }, ctx) => {
				await change((draft) => heard(draft, chat, news, Date.now(), newToken), ctx);
				return null;
			},
			leave: async ({ guest, chat }, ctx) => {
				await change((draft) => leave(draft, guest, chat), ctx);
				return null;
			},
			again: async ({ guest, chat }, ctx) => {
				if (seatOf(state.value, guest, chat) !== undefined)
					await change((draft) => again(draft, guest, chat, Date.now()), ctx);
				return null;
			},
			forgetChat: async ({ chat }, ctx) => {
				await change((draft) => forgetChat(draft, chat), ctx);
				return null;
			},
			setWrites: ({ guest, on }, ctx) =>
				change((draft) => {
					const found = guestOf(draft, guest);
					if (found !== undefined) found.writes = on;
					if (!on) {
						draft.picks = draft.picks.filter((each) => each.guest !== guest);
						lock(draft, guest);
					}
					return null;
				}, ctx),
			pick: ({ guest, captain, chat, by }, ctx) =>
				change((draft) => {
					const found = guestOf(draft, guest);
					if (!found?.writes || pickOf(draft, guest, captain) !== undefined) return null;
					const lift = found.lifters.includes(by) ? { id: uuidv7(), by } : null;
					draft.picks.push({ guest, captain, chat, by, pass: newToken(), sent: [], answered: [], open: [], lift });
					return null;
				}, ctx),
			unpick: ({ guest, captain }, ctx) =>
				change((draft) => {
					draft.picks = draft.picks.filter((each) => each.guest !== guest || each.captain !== captain);
					return null;
				}, ctx),
			setLock: async ({ guest, on, by }, ctx) => {
				const captains = on
					? []
					: state.value.picks.flatMap((each) => (each.guest === guest ? [each.captain] : []));
				const directed = await asRoot((root) => directedBy(by, captains, runtime.value, root), ctx);
				if (!on && directed === undefined) throw invalid("args", "guests: Captains can't be asked now");
				return change((draft) => {
					const chats = (directed ?? []).map(({ session }) => session);
					if (on) lock(draft, guest);
					else lift(draft, guest, by, chats, uuidv7);
					return null;
				}, ctx);
			},
			isOpen: (asked, ctx) => isOpen(asked, ctx),
			answerLetter: async (said) => {
				// In the server's own time: an answer that went out is counted, also if its chat closes meanwhile.
				const ctx = live;
				if (ctx === undefined) throw invalid("args", "guests: not running");
				return answerTo({ ...said, text: said.text.slice(0, ANSWER_MAX) }, ctx);
			},
		};
	});
}

const NOT_YET: Test = {
	address: { state: "waiting", why: "none" },
	wake: { state: "waiting", why: "none" },
	key: { state: "waiting", why: "none" },
};
