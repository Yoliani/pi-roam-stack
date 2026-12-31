// Who is let in to what: a chat's own worker says what was said there, a person sees the guests they may call and those
// in a chat they may write in, and an Admin of a guest sets it up.

import {
	allow,
	type Context,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type JsonValue,
	type PersonId,
	type SessionId,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { People, PersonsRemoved, ServerRuntime, SessionAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { Callable, type Faced, GuestKind, Hub, MAY_NOTHING, NAME, Seats, WIDE } from "./contract.ts";
import { isWrittenTo } from "./letters.ts";
import { messages } from "./messages.ts";
import { type GuestsContext, guestsPlugin } from "./plugin.ts";
import { keyOf, mayCall, mayShare } from "./server/access.ts";
import { captainsHere, choicesOf, directedBy, isHarness } from "./server/captains.ts";
import { Desk, serveDesk } from "./server/desk.ts";
import { type Guest, guestOf, seatOf } from "./state.ts";

const checkName = (name: string) => {
	if (!NAME.test(name))
		throw invalid("args", "guests: a name is one word", { message: messages.message("nameWrong") });
};

export default defineFacet((host, self) => {
	serveDesk(host);
	contribute(host, guestsPlugin.id("open"), (part) => {
		// Held, so that calls go out and the door is open without anybody looking.
		const desk = part.get(Desk, {});
		const runtime = part.registry(ServerRuntime);
		const isGone = (person: PersonId, ctx: Context) =>
			runtime.value.host.root(
				async (root) => (await (await root.get(People, {})).named({ person }, root)) === null,
				ctx,
			);
		// Its person was taken away by hand: the switches that need it are off with it.
		part.contribute(PersonsRemoved, async (persons: readonly PersonId[], ctx) => {
			for (const { guest, access, may } of desk.known.value.guests)
				if (access !== null && persons.includes(access.person) && (await isGone(access.person, ctx)))
					await desk.setMay(
						{ guest, may: { ...may, ...Object.fromEntries(WIDE.map((each) => [each, false])) } },
						ctx,
					);
		});
	});
	self.contribute(SessionRemoved, async (chat: SessionId, ctx) => {
		await (await ctx.get(Desk, {})).forgetChat({ chat }, ctx);
	});

	thingServer(host, GuestKind, {
		making: async ({ thing, input }, ctx) => {
			checkName(input.handle);
			await (await ctx.get(Desk, {})).add({ guest: thing, name: input.handle }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Desk, {})).remove({ guest: thing }, ctx);
		},
		// Pages open while this version is applied know nothing of captains.
		accepts: { 1: {} },
		implement: ({ self, thing: guest, caller }) => {
			const desk = self.get(Desk, {});
			const runtime = self.registry(ServerRuntime);
			const show = <T extends JsonValue>(pick: (guest: Guest) => T, none: T) =>
				self.derive([desk.known], ([known]) => {
					const found = guestOf(known, guest);
					return found === undefined ? none : pick(found);
				});
			return {
				handle: () => show(({ name }) => name, ""),
				about: () => show(({ about }) => about, ""),
				face: () => show(({ face }) => face, ""),
				may: () => show(({ may }) => may, MAY_NOTHING),
				hooked: () => show(({ hook }) => hook !== "", false),
				keyed: () => show(({ hash }) => hash !== "", false),
				address: () => show(({ address }) => address, ""),
				port: () => self.derive([desk.known], ([{ port }]) => port),
				door: () => self.derive([desk.door], ([now]) => now),
				test: () =>
					self.derive([desk.tests], ([tests]) => tests.find((each) => each.guest === guest)?.test ?? null),
				introduce: ({ handle, about, face }, ctx) => {
					const now = guestOf(desk.known.value, guest);
					if (handle !== undefined) checkName(handle);
					const next = {
						name: handle ?? now?.name ?? "",
						about: about ?? now?.about ?? "",
						face: face ?? now?.face ?? "",
					};
					return desk.introduce({ guest, ...next }, ctx);
				},
				setMay: async (may, ctx) => {
					const now = guestOf(desk.known.value, guest)?.may ?? MAY_NOTHING;
					// Asked as the person who calls, never as the server that carries it out.
					const { principal } = ctx;
					const { host } = runtime.value;
					const allowed = () =>
						host.root((root) => host.root((own) => mayShare(guest, root, own), root, { principal }), ctx);
					if (WIDE.some((each) => may[each] && !now[each]) && !(await allowed()))
						throw forbidden("guests: only who may share its project can give it more there", {
							message: messages.message("mayNotShare"),
						});
					return desk.setMay({ guest, may }, ctx);
				},
				setHook: (hook, ctx) => desk.setHook({ guest, ...hook }, ctx),
				setAddress: ({ address }, ctx) => desk.setAddress({ guest, address }, ctx),
				setPort: ({ port }, ctx) => desk.setPort({ port }, ctx),
				newKey: (_args, ctx) => desk.newKey({ guest }, ctx),
				runTest: (_args, ctx) => desk.runTest({ guest }, ctx),
				writes: () => show(({ writes }) => writes, false),
				picks: () =>
					self.derive([desk.known], ([{ picks }]) =>
						picks.filter((each) => each.guest === guest).map(({ captain }) => captain),
					),
				lifted: () => show(({ lifters }) => lifters.length > 0, false),
				setLock: ({ on }, ctx) => {
					if (caller.kind !== "person") throw forbidden("guests: only people change the lock");
					return desk.setLock({ guest, on, by: caller.person }, ctx);
				},
				setWrites: ({ on }, ctx) => desk.setWrites({ guest, on }, ctx),
				captains: async (_args, ctx) => {
					if (caller.kind !== "person") return null;
					const { principal } = ctx;
					const { host } = runtime.value;
					const mine = await host.root(
						(root) => host.root((own) => choicesOf(caller.person, runtime.value, root, own), root, { principal }),
						ctx,
					);
					if (mine === undefined) return null;
					const picked = desk.known.value.picks.filter((each) => each.guest === guest);
					const others = picked
						.filter(({ captain }) => !mine.some((each) => each.captain === captain))
						.map(({ captain, chat: session }) => ({ captain, session, name: "", about: "" }));
					return host.root(
						(root) =>
							Promise.all(
								[...mine, ...others].map(async ({ session, ...shown }) => {
									const pick = picked.find((each) => each.captain === shown.captain);
									const harness = (await isHarness(session, root)) === true;
									return {
										...shown,
										picked: pick !== undefined,
										lifted: (pick?.lift ?? null) !== null,
										harness,
									};
								}),
							),
						ctx,
					);
				},
				pick: async ({ captain, on }, ctx) => {
					if (!on) return desk.unpick({ guest, captain }, ctx);
					const { host } = runtime.value;
					const found =
						caller.kind === "person"
							? await host.root((root) => directedBy(caller.person, [captain], runtime.value, root), ctx)
							: undefined;
					const chosen = found?.find((each) => each.captain === captain);
					if (caller.kind !== "person" || chosen === undefined)
						throw forbidden("guests: only somebody whose words direct this captain can pick it", {
							message: messages.message("mayNotPick"),
						});
					return desk.pick({ guest, captain, chat: chosen.session, by: caller.person }, ctx);
				},
			};
		},
	});

	host.serve(
		Hub,
		(_params, _principal, { session }, object) => {
			const desk = object.get(Desk, {});
			const runtime = object.registry(ServerRuntime);
			return {
				written: object.derive(
					[desk.known],
					([known]) => captainsHere(runtime.value) && isWrittenTo(known, session),
				),
				isOpen: (asked, ctx) => desk.isOpen({ chat: session, ...asked }, ctx),
				answer: (said, ctx) => desk.answerLetter({ chat: session, ...said }, ctx),
				here: async () => {
					const { guests, seats } = desk.known.value;
					const here = seats.filter(({ chat, on }) => on && chat === session);
					return {
						guests: guests.flatMap(({ guest, name, about, may }) => (may.agents ? [{ guest, name, about }] : [])),
						seen: here.length === 0 ? null : Math.min(...here.map(({ seen }) => seen)),
					};
				},
				heard: async ({ lines, tags, settled }, ctx) => {
					// The person who wrote `@` has to be one who may use that guest. An agent's own call: the guest's switch.
					const may = await runtime.value.host.root(
						(root) => Promise.all(tags.map(({ guest, by }) => by === null || mayCall(by, guest, root))),
						ctx,
					);
					return desk.heard({ chat: session, lines, tags: tags.filter((_, index) => may[index]), settled }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker" ? allow({ session: principal.session }) : deny("A chat's own worker only"),
				),
		},
	);

	host.serve(
		Callable,
		(_params, principal, _admitted, object) => {
			const shown = object.writable<Faced[]>([]);
			const desk = object.get(Desk, {});
			const runtime = object.registry(ServerRuntime);
			let latest = 0;
			const look = async (ctx: GuestsContext) => {
				if (principal.kind !== "person") return;
				const own = ++latest;
				const { guests } = desk.known.value;
				const may = await runtime.value.host.root(
					(root) => Promise.all(guests.map(({ guest }) => mayCall(principal.person, guest, root))),
					ctx,
				);
				const next = guests.flatMap(({ guest, name, about, face }, index) =>
					may[index] ? [{ guest, name, about, face }] : [],
				);
				if (own === latest && JSON.stringify(next) !== JSON.stringify(shown.value)) shown.set(next);
			};
			object.onLive(async (ctx) => {
				let last = "";
				const changed = async () => {
					const now = JSON.stringify(
						desk.known.value.guests.map(({ guest, name, about, face }) => [guest, name, about, face]),
					);
					if (now === last) return;
					last = now;
					await look(ctx);
				};
				const watch = await desk.known.watch(ctx);
				watch.start(async (call) => {
					if (call.kind === "value") await changed();
				});
				try {
					await changed();
					await untilAborted(ctx);
				} finally {
					await watch.stop();
				}
			});
			return {
				guests: object.derive([shown], ([guests]) => guests),
				look: async (_args, ctx) => {
					await look(ctx);
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("People only")) },
	);

	host.serve(
		Seats,
		({ session }, _principal, _admitted, object) => {
			const desk = object.get(Desk, {});
			const runtime = object.registry(ServerRuntime);
			return {
				seats: object.derive([desk.known], ([known]) =>
					known.guests.flatMap(({ guest, name, face, may }) => {
						const seat = seatOf(known, guest, session);
						if (!seat?.on) return [];
						return [{ guest, name, face, state: seat.state, why: seat.why, at: seat.at, along: may.along }];
					}),
				),
				writers: object.derive([desk.known], ([{ guests, picks }]) => {
					if (!captainsHere(runtime.value)) return [];
					return guests.flatMap(({ guest, name, face, writes }) =>
						writes && picks.some((each) => each.guest === guest && each.chat === session)
							? [{ guest, name, face }]
							: [],
					);
				}),
				stop: async ({ guest }, ctx) => {
					for (const { captain, chat, ...pick } of desk.known.value.picks)
						if (pick.guest === guest && chat === session) await desk.unpick({ guest, captain }, ctx);
					return null;
				},
				leave: ({ guest }, ctx) => desk.leave({ guest, chat: session }, ctx),
				again: ({ guest }, ctx) => desk.again({ guest, chat: session }, ctx),
			};
		},
		{
			admit: ({ session }, principal, admitting) => {
				if (principal.kind !== "person") return constant(deny("People only"));
				const { answer } = admitting.get(SessionAccess, { session, callerKey: keyOf(principal.person) });
				return admitting.derive([answer], ([now]) =>
					now?.ticks.includes("send") ? allow({}) : deny("Not in this chat"),
				);
			},
		},
	);
});
