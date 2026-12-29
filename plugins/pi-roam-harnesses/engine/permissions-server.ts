// Serves `permissions.ts`: who may change a level, and which one a turn has.

import {
	type Admission,
	allow,
	and,
	bool,
	type Ctx,
	constant,
	contribute,
	deny,
	eq,
	type FacetHost,
	int,
	invalid,
	lt,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, callerOfPrincipal, givesTo, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { HARNESS_ID_MAX, HARNESS_IDS, type HarnessId } from "../harnesses.ts";
import { atMost, Level } from "../levels.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessProvider, levelFor } from "./contract.ts";
import { piOf } from "./lists-server.ts";
import { ChatPermission, LevelNow, NewPermission, TurnPermission } from "./permissions.ts";
import { type Kept, Rows } from "./rows.ts";

const Name = str<HarnessId>({ max: HARNESS_ID_MAX });

/**
 * A chat's level. `isChosen`: a person chose it, or its first turn settled it; else it follows its parent. `parent`: the
 * conversation of the same session it was started from and can't go beyond, `""`: none.
 */
const Chats = harnessesPlugin.table("chat-permissions", {
	version: 1,
	columns: {
		session: SessionId,
		conversation: str<ConversationKey>(),
		level: str<Level>(),
		isChosen: bool(),
		parent: str(),
	},
	key: ["session", "conversation"],
});

/** What a person chose on New for a harness, each with its time: a chat takes the one that stood when it was made. */
const Picks = harnessesPlugin.table("new-permissions", {
	version: 1,
	columns: { person: str(), harness: str<HarnessId>(), at: int(), level: str<Level>() },
	key: ["person", "harness", "at"],
});
/** How long an older choice is kept: a chat made before the next one may not have started yet. */
const PICK_MS = 3_600_000;

const Chat = obj({ conversation: ConversationKey, level: Level, isChosen: bool(), parent: str() });
type Chat = Static<typeof Chat>;
const Pick = obj({ at: int(), level: Level });

const Permissions = harnessesPlugin.local("permissions", {
	version: 1,
	params: {},
	members: {
		chats: queries(Chat, {
			ofSession: obj({ session: SessionId }),
			one: obj({ session: SessionId, conversation: ConversationKey }),
		}),
		/** The newest first. */
		picks: queries(Pick, { ofPerson: obj({ person: str(), harness: Name }) }),
		setChat: method(obj({ session: SessionId, chat: Chat })),
		setPick: method(obj({ person: str(), harness: Name, level: Level })),
	},
});

/** The most conversations of a session that are read at once. */
const CHATS_MAX = 1_000;

/** When `session` was made, as its id says (a UUID of version 7). */
export const madeAt = (session: string): number => Number.parseInt(session.replaceAll("-", "").slice(0, 12), 16);

/** Whether `session` was there before chats had levels: those go on asking. */
const isBefore = (session: string, { since }: Kept): boolean => since === 0 || madeAt(session) < since;

/** What a chat of before has: it asked first, unless its harness was set to start by its own settings. */
const levelBefore = (harness: HarnessId, { before }: Kept): Level => (before.includes(harness) ? "own" : "ask");

type InChat = { readonly granted: ("read" | "configure")[] };
const READS: Admission<InChat> = allow({ granted: ["read"] });
const READS_AND_SETS: Admission<InChat> = allow({ granted: ["read", "configure"] });
const NO_CHAT: Admission<never> = deny("harnesses: no access to this session");

/** Whether `provider` is the harnesses', among what a caller is given at a place. */
const isOurs = (given: Readonly<Record<string, { readonly kind: string }>>, provider: string): boolean =>
	given[provider]?.kind === HarnessProvider.name;

/** The chat `conversation` was started from, among `chats` of its session. */
function parentIn(chats: readonly Chat[], conversation: ConversationKey): Chat | undefined {
	const parent = chats.find((one) => one.conversation === conversation)?.parent;
	return parent ? chats.find((one) => one.conversation === parent) : undefined;
}

/** What `conversation` has now, never more than its parent; `null`: nothing is kept of it yet. */
function levelIn(chats: readonly Chat[], conversation: ConversationKey): Level | null {
	const own = chats.find((one) => one.conversation === conversation);
	if (own === undefined) return null;
	const most = parentIn(chats, conversation)?.level;
	return atMost(own.isChosen || most === undefined || most === "own" ? own.level : most, most);
}

export function servePermissions(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Permissions, (_params, self) => {
		const chats = self.table(Chats);
		const picks = self.table(Picks);
		const fields = ["conversation", "level", "isChosen", "parent"] as const;
		return {
			chats: self.queries(
				chats,
				{
					map: ({ conversation, level, isChosen, parent }) => ({ conversation, level, isChosen, parent }),
					reads: fields,
				},
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Chats).where((row) => eq(row.session, session)),
					one: ({ session, conversation }: { session: SessionId; conversation: ConversationKey }) =>
						query(Chats).where((row) => and(eq(row.session, session), eq(row.conversation, conversation))),
				},
			),
			picks: self.queries(
				picks,
				{ map: ({ at, level }) => ({ at, level }), reads: ["at", "level"] },
				{
					ofPerson: ({ person, harness }: { person: string; harness: HarnessId }) =>
						query(Picks)
							.where((row) => and(eq(row.person, person), eq(row.harness, harness)))
							.orderBy((row) => row.at, "desc"),
				},
			),
			setChat: ({ session, chat }, ctx) =>
				self.tx(async (tx) => {
					tx.put(chats, { session, ...chat });
					return null;
				}, ctx),
			setPick: ({ person, harness, level }, ctx) =>
				self.tx(async (tx) => {
					const at = Date.now();
					// The one that stood an hour ago may still be a chat's; those before it are nobody's.
					const of = query(Picks)
						.where((row) => and(and(eq(row.person, person), eq(row.harness, harness)), lt(row.at, at - PICK_MS)))
						.orderBy((row) => row.at, "desc");
					const [stood] = (await tx.page(picks, of, 1)).items;
					if (stood !== undefined)
						tx.deleteWhere(picks, (row) =>
							and(and(eq(row.person, person), eq(row.harness, harness)), lt(row.at, stood.at)),
						);
					tx.put(picks, { person, harness, at, level });
					return null;
				}, ctx),
		};
	});

	host.serve(
		ChatPermission,
		({ session, conversation, provider }, _principal, _admitted, self) => {
			const permissions = self.get(Permissions, {});
			const rows = self.liveQuery(permissions.chats.ofSession, { session }, { first: CHATS_MAX });
			const { kept } = self.get(Rows, { thing: provider });
			return {
				level: () => self.derive([rows], ([{ rows: chats }]) => levelIn(chats, conversation)),
				most: () => self.derive([rows], ([{ rows: chats }]) => parentIn(chats, conversation)?.level ?? null),
				found: () =>
					self.derive([kept], ([now]) =>
						HARNESS_IDS.map((harness) => ({
							harness,
							level: isBefore(session, now) ? levelBefore(harness, now) : levelFor(now.settings, harness),
						})),
					),
				set: async ({ level }, ctx) => {
					const chats = (await permissions.chats.ofSession.page({ session }, CHATS_MAX, ctx)).items;
					const most = parentIn(chats, conversation)?.level;
					if (atMost(level, most) !== level)
						throw invalid("args", "harnesses: more than its parent chat may do", {
							message: messages.message("moreThanParent"),
						});
					const parent = chats.find((one) => one.conversation === conversation)?.parent ?? "";
					await permissions.setChat({ session, chat: { conversation, level, isChosen: true, parent } }, ctx);
					return null;
				},
			};
		},
		{
			// People alone: a session's worker, and with it its agents and harnesses, reads its turns' levels elsewhere.
			admit: ({ session, provider }, principal, self) => {
				if (principal.kind !== "person") return constant(deny("harnesses: for people"));
				const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
				const things = givesTo(self, session, callerOfPrincipal(principal));
				return self.derive([answer, things], ([given, there]) => {
					if (given?.ticks.includes("read") !== true || !isOurs(there, provider)) return NO_CHAT;
					return given.ticks.includes("configure") ? READS_AND_SETS : READS;
				});
			},
		},
	);

	host.serve(
		NewPermission,
		({ harness, provider }, principal, _admitted, self) => {
			const permissions = self.get(Permissions, {});
			// Admission lets in people alone.
			const person = principal.kind === "person" ? String(principal.person) : "";
			const newest = self.liveQuery(permissions.picks.ofPerson, { person, harness }, { first: 1 });
			const { kept } = self.get(Rows, { thing: provider });
			return {
				level: self.derive(
					[newest, kept],
					([{ rows }, { settings }]) => rows[0]?.level ?? levelFor(settings, harness),
				),
				set: async ({ level }, ctx) => permissions.setPick({ person, harness, level }, ctx),
			};
		},
		{
			admit: ({ workspace, provider }, principal, self) => {
				if (principal.kind !== "person") return constant(deny("harnesses: for people"));
				return self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([given]) =>
					Object.hasOwn(given, workspace) && isOurs(given, provider)
						? allow({ granted: ["pick"] })
						: deny("harnesses: not present here"),
				);
			},
		},
	);

	host.serve(
		LevelNow,
		({ session, conversation }, _principal, _admitted, self) => {
			const rows = self.liveQuery(self.get(Permissions, {}).chats.ofSession, { session }, { first: CHATS_MAX });
			return { level: () => self.derive([rows], ([{ rows: chats }]) => levelIn(chats, conversation)) };
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({ granted: ["read"] })
						: deny("harnesses: for the session's own worker"),
				),
		},
	);

	host.serve(
		TurnPermission,
		({ session }, _principal, _admitted, self) => {
			const permissions = self.get(Permissions, {});
			const rowOf = async (conversation: ConversationKey, ctx: Ctx<PiRoamPrincipal>) =>
				(await permissions.chats.one.page({ session, conversation }, 1, ctx)).items[0];
			/** What its maker chose for new chats when this one was made. */
			const pickOf = async (person: string, harness: HarnessId, ctx: Ctx<PiRoamPrincipal>) => {
				if (person === "") return undefined;
				const all = (await permissions.picks.ofPerson.page({ person, harness }, 100, ctx)).items;
				return all.find(({ at }) => at <= madeAt(session))?.level;
			};
			return {
				of: async ({ conversation, harness, person, hasWorked, branchOf, parent }, ctx) => {
					const { thing } = await piOf(ctx);
					const now = (await ctx.get(Rows, { thing })).kept.value;
					const isOld = isBefore(session, now);
					const own = await rowOf(conversation, ctx);
					const itself = () => (isOld ? levelBefore(harness, now) : levelFor(now.settings, harness));
					if (parent === null) {
						const level =
							own?.level ??
							// A branch of a chat has what that chat has.
							(branchOf === null ? undefined : (await rowOf(branchOf, ctx))?.level) ??
							(isOld ? undefined : await pickOf(person, harness, ctx)) ??
							itself();
						// From now on it is the chat's: another default changes no chat that is there.
						if (own === undefined)
							await permissions.setChat(
								{ session, chat: { conversation, level, isChosen: true, parent: "" } },
								ctx,
							);
						return { level };
					}
					const above =
						(await rowOf(parent.conversation, ctx))?.level ??
						(parent.harness === null
							? undefined
							: isOld
								? levelBefore(parent.harness, now)
								: levelFor(now.settings, parent.harness));
					// A subagent that worked before goes on asking; a new one is as its parent chat.
					const isAsking = own === undefined && isOld && hasWorked;
					const isChosen = own?.isChosen ?? isAsking;
					const follows = above === undefined || above === "own" ? levelFor(now.settings, harness) : above;
					const wanted = own?.isChosen ? own.level : isAsking ? levelBefore(harness, now) : follows;
					const level = atMost(wanted, above);
					const chat = { conversation, level: isChosen ? wanted : level, isChosen, parent: parent.conversation };
					if (JSON.stringify(own) !== JSON.stringify(chat)) await permissions.setChat({ session, chat }, ctx);
					return { level };
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("harnesses: for the session's own worker"),
				),
		},
	);
	contribute(host, harnessesPlugin.id("keep-permissions"), (self) => {
		self.get(Permissions, {});
	});
}
