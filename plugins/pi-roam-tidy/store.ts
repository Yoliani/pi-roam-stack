// What the plugin keeps, one store per Pi: each person's archives and rule, since when a session was there for a rule,
// and what was found out about a session once (`Known`), so its worker isn't started again while nothing is new. It
// checks no caller and archives nothing.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	epochOf,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { By, Done, HISTORY_KEPT, type Rule } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";
import { Reason } from "./reasons.ts";

/** Where an archive stands: begun, done, or restored since. */
type State = "archiving" | "archived" | "restored";

const Archives = tidyPlugin.table("archives", {
	version: 1,
	columns: {
		person: PersonId,
		session: SessionId,
		name: str(),
		place: WorkspaceId,
		at: EpochMs,
		by: str(),
		batch: str(),
		idle: int(),
		state: str(),
		restoredAt: EpochMs,
	},
	key: ["person", "session", "at"],
	indexes: {
		by_person: ["person", "at", "session"],
		by_state: ["state", "person", "at", "session"],
		by_batch: ["person", "batch", "at", "session"],
		by_session: ["session", "at", "person"],
	},
});

const Rules = tidyPlugin.table("rules", {
	version: 1,
	columns: {
		person: PersonId,
		isOn: bool(),
		days: int(),
		places: json(union([arr(str<WorkspaceId>()), nul()]), { version: 1 }),
		lookedAt: EpochMs,
		archived: int(),
		trouble: str(),
	},
	key: ["person"],
	indexes: { by_on: ["isOn", "person"] },
});

/**
 * Since when a session is there for a person's rule: `0`, since it was turned on; later, it came back or came in then
 * (restored, moved, let in on, or was last seen snoozed), and has all its days before it from there.
 */
const Since = tidyPlugin.table("since", {
	version: 1,
	columns: { person: PersonId, session: SessionId, since: EpochMs },
	key: ["person", "session"],
	indexes: { by_session: ["session", "person"] },
});

const KnownTable = tidyPlugin.table("known", {
	version: 1,
	columns: {
		session: SessionId,
		touchedAt: EpochMs,
		answeredAt: EpochMs,
		why: json(arr(str()), { version: 1 }),
	},
	key: ["session"],
});

/** What a last look found in a session, true while nothing is new in it since. */
export const Known = obj({
	session: SessionId,
	touchedAt: EpochMs,
	answeredAt: EpochMs,
	why: arr(Reason),
});
export type Known = Static<typeof Known>;

export const RuleRecord = obj({
	person: PersonId,
	isOn: bool(),
	days: int(),
	places: union([arr(str<WorkspaceId>()), nul()]),
	lookedAt: EpochMs,
	archived: int(),
	trouble: str(),
});
export type RuleRecord = Static<typeof RuleRecord>;

const One = { person: PersonId, session: SessionId, at: EpochMs };

export const TidyStore = tidyPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Moves with every change a person may see. */
		revision: int(),
		/** Says that an archive begins. */
		begin: method(obj({ ...One, name: str(), place: str<WorkspaceId>(), by: By, batch: str(), idle: int() })),
		/** How it ended: archived, or not, which leaves no trace. */
		settle: method(obj({ ...One, done: bool() })),
		/** The archives that were begun and never settled: Pi stopped in the middle. */
		unsettled: method(obj({}), arr(obj(One))),
		/** A person's archives, the newest first. */
		archives: method(
			obj({ person: PersonId, archived: bool(), batch: union([str(), nul()]), limit: int() }),
			obj({ rows: arr(Done), more: bool() }),
		),
		/** Says that these stand no longer archived; their rules' days begin anew. */
		restored: method(obj({ person: PersonId, sessions: arr(SessionId), now: EpochMs })),
		rule: method(obj({ person: PersonId }), union([RuleRecord, nul()])),
		rulesOn: method(obj({}), arr(RuleRecord)),
		turnOn: method(
			obj({
				person: PersonId,
				days: int(),
				places: union([arr(str<WorkspaceId>()), nul()]),
				/** The sessions there now: known from before, but those with a later start of their own. */
				sessions: arr(SessionId),
			}),
		),
		turnOff: method(obj({ person: PersonId })),
		looked: method(obj({ person: PersonId, now: EpochMs, archived: int(), trouble: str() })),
		since: method(obj({ person: PersonId }), arr(obj({ session: SessionId, since: EpochMs }))),
		/** Notes which sessions came (at `now`) and which are gone. */
		notice: method(obj({ person: PersonId, came: arr(SessionId), gone: arr(SessionId), now: EpochMs })),
		known: method(obj({ sessions: arr(SessionId) }), arr(Known)),
		learn: method(obj({ session: SessionId, touchedAt: EpochMs, answeredAt: EpochMs, why: arr(Reason) })),
		forgetSession: method(obj({ session: SessionId })),
		forgetPersons: method(obj({ persons: arr(PersonId) })),
	},
});

const PAGE = 500;
const NEVER = epochOf(0);

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TidyStore, (_params, self) => {
		const archives = self.table(Archives);
		const rules = self.table(Rules);
		const since = self.table(Since);
		const known = self.table(KnownTable);
		// A start of its own, so a page from before a restart reads again.
		const revision = self.writable<number>(epochNow());
		type At = Parameters<typeof self.tx>[1];
		const write = async (act: (tx: Tx) => Promise<unknown>, ctx: At): Promise<null> => {
			await self.tx(act, ctx);
			revision.set(revision.value + 1);
			return null;
		};
		/** Every row of `page`, however many. */
		const every = async <T>(
			page: (after: { after?: string }) => Promise<{ items: readonly T[]; next?: string | undefined }>,
		): Promise<T[]> => {
			const found: T[] = [];
			let after: string | undefined;
			do {
				const now = await page(after === undefined ? {} : { after });
				found.push(...now.items);
				after = now.next;
			} while (after !== undefined);
			return found;
		};
		// Index `by_session`.
		const ofSession = (tx: Tx, session: SessionId) =>
			every((after) =>
				tx.page(
					archives,
					query(Archives)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.at, "asc"),
					PAGE,
					after,
				),
			);
		const sinceOf = (tx: Tx, person: PersonId) =>
			every((after) =>
				tx.page(
					since,
					query(Since).where((row) => eq(row.person, person)),
					PAGE,
					after,
				),
			);
		// Index `by_session`: everybody whose rule knows it.
		const knowing = async (tx: Tx, session: SessionId): Promise<PersonId[]> =>
			(
				await tx.page(
					since,
					query(Since).where((row) => eq(row.session, session)),
					PAGE,
				)
			).items.map(({ person }) => person);
		const put = (tx: Tx, person: PersonId, session: SessionId, at: EpochMs) =>
			tx.put(since, { person, session, since: at });

		return {
			revision: self.derive([revision], ([now]) => now),
			begin: ({ person, session, at, ...row }, ctx) =>
				write(async (tx) => {
					// Index `by_person`: the oldest past those kept go.
					const kept = await tx.page(
						archives,
						query(Archives)
							.where((each) => eq(each.person, person))
							.orderBy((each) => each.at, "asc"),
						HISTORY_KEPT,
					);
					if (kept.items.length === HISTORY_KEPT) {
						const [old] = kept.items;
						tx.delete(archives, { person, session: old!.session, at: old!.at });
					}
					const state: State = "archiving";
					tx.put(archives, { person, session, at, ...row, state, restoredAt: NEVER });
				}, ctx),
			settle: ({ done, ...key }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(archives, key);
					if (row?.state !== "archiving") return;
					if (!done) return tx.delete(archives, key);
					tx.update(archives, key, { state: "archived" });
					// Whoever restores it, and however: seen again, it begins its days anew.
					for (const person of await knowing(tx, key.session)) tx.delete(since, { person, session: key.session });
				}, ctx),
			unsettled: (_args, ctx) =>
				self.tx(async (tx) => {
					// Index `by_state`.
					const found = await tx.page(
						archives,
						query(Archives).where((row) => eq(row.state, "archiving")),
						PAGE,
					);
					return found.items.map(({ person, session, at }) => ({ person, session, at }));
				}, ctx),
			archives: ({ person, archived, batch, limit }, ctx) =>
				self.tx(async (tx) => {
					const of =
						batch !== null
							? // Index `by_batch`.
								query(Archives)
									.where((row) => and(eq(row.person, person), eq(row.batch, batch)))
									.orderBy((row) => row.at, "desc")
							: archived
								? // Index `by_state`.
									query(Archives)
										.where((row) => and(eq(row.state, "archived"), eq(row.person, person)))
										.orderBy((row) => row.at, "desc")
								: // Index `by_person`.
									query(Archives)
										.where((row) => eq(row.person, person))
										.orderBy((row) => row.at, "desc");
					const page = await tx.page(archives, of, limit);
					return {
						rows: page.items
							.filter(({ state }) => state !== "archiving" && (!archived || state === "archived"))
							// Cast: only this store writes `by`.
							.map(({ state: _state, person: _person, ...row }) => ({ ...row, by: row.by as By })),
						more: page.next !== undefined,
					};
				}, ctx),
			restored: ({ person, sessions, now }, ctx) =>
				write(async (tx) => {
					for (const session of sessions) {
						for (const each of await knowing(tx, session)) put(tx, each, session, now);
						put(tx, person, session, now);
						// Whoever archived it: it stands there again for all of them.
						for (const { person: of, at, state } of await ofSession(tx, session))
							if (state === "archived")
								tx.update(archives, { person: of, session, at }, { state: "restored", restoredAt: now });
					}
				}, ctx),
			rule: ({ person }, ctx) => self.tx(async (tx) => (await tx.get(rules, { person })) ?? null, ctx),
			rulesOn: (_args, ctx) =>
				self.tx(
					(tx) =>
						// Index `by_on`.
						every((after) =>
							tx.page(
								rules,
								query(Rules).where((row) => eq(row.isOn, true)),
								PAGE,
								after,
							),
						),
					ctx,
				),
			turnOn: ({ person, days, places, sessions }, ctx) =>
				write(async (tx) => {
					const now = new Map((await sinceOf(tx, person)).map((row) => [row.session, row.since]));
					for (const session of sessions) if (!now.has(session)) put(tx, person, session, NEVER);
					tx.put(rules, { person, isOn: true, days, places, lookedAt: NEVER, archived: 0, trouble: "" });
				}, ctx),
			turnOff: ({ person }, ctx) =>
				write(async (tx) => {
					if ((await tx.get(rules, { person })) !== undefined) tx.update(rules, { person }, { isOn: false });
				}, ctx),
			looked: ({ person, now, archived, trouble }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(rules, { person });
					if (row !== undefined) tx.update(rules, { person }, { lookedAt: now, archived, trouble });
				}, ctx),
			since: ({ person }, ctx) =>
				self.tx(
					async (tx) => (await sinceOf(tx, person)).map(({ session, since: at }) => ({ session, since: at })),
					ctx,
				),
			notice: ({ person, came, gone, now }, ctx) =>
				self.tx(async (tx) => {
					for (const session of gone) tx.delete(since, { person, session });
					for (const session of came) put(tx, person, session, now);
					return null;
				}, ctx),
			known: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					const found: Known[] = [];
					for (const session of sessions) {
						const row = await tx.get(known, { session });
						// Cast: only this store writes `why`.
						if (row !== undefined) found.push({ ...row, why: row.why as Reason[] });
					}
					return found;
				}, ctx),
			learn: ({ session, ...seen }, ctx) =>
				self.tx(async (tx) => {
					tx.put(known, { session, ...seen });
					return null;
				}, ctx),
			forgetSession: ({ session }, ctx) =>
				write(async (tx) => {
					tx.delete(known, { session });
					for (const { person, at } of await ofSession(tx, session)) tx.delete(archives, { person, session, at });
					for (const person of await knowing(tx, session)) tx.delete(since, { person, session });
				}, ctx),
			forgetPersons: ({ persons }, ctx) =>
				write(async (tx) => {
					for (const person of persons) {
						tx.delete(rules, { person });
						for (const { session } of await sinceOf(tx, person)) tx.delete(since, { person, session });
						const theirs = await every((after) =>
							tx.page(
								archives,
								query(Archives)
									.where((row) => eq(row.person, person))
									.orderBy((row) => row.at, "asc"),
								PAGE,
								after,
							),
						);
						for (const { session, at } of theirs) tx.delete(archives, { person, session, at });
					}
				}, ctx),
		};
	});
}

/** `row` as its person sees it; none: off, with the usual days. */
export const ruleOf = (row: RuleRecord | null, usual: number): Rule =>
	row === null
		? { on: false, days: usual, places: null, lookedAt: NEVER, archived: 0, trouble: "" }
		: {
				on: row.isOn,
				days: row.days,
				places: row.places,
				lookedAt: row.lookedAt,
				archived: row.archived,
				trouble: row.trouble as Rule["trouble"],
			};
