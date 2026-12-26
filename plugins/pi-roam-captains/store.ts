// One row per captain, keyed by its place: its crew thing, what its make was given, its chat once made, its line and its
// crew limit. One per session a captain started: its role and when it was started. And one per report kept while its
// captain's chat is away (`held.ts`).

import {
	arr,
	bool,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CrewId, DEFAULT_LIMIT, Files, type Role } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";

/** A captain as stored; `name` is the one it was made with (`nameOf`: the one now), `session` is `""` until its chat is made, `greeted` whether its purpose reached that chat. */
export const CaptainRow = obj({
	captain: WorkspaceId,
	crew: CrewId,
	name: str(),
	purpose: str(),
	session: str<SessionId | "">(),
	files: union([Files, nul()]),
	greeted: bool(),
	about: str(),
	face: str(),
	crewLimit: int(),
});

/** A captain as stored (see `CaptainRow`). */
export type CaptainRow = Static<typeof CaptainRow>;

/** A session a captain started, as stored; `role` is `""` for none. */
export const StartedRow = obj({ session: SessionId, crew: CrewId, role: str<Role | "">(), startedAt: EpochMs });

/**
 * A report kept for a captain, as stored: in the order of `seq`; `run` as its session names it, `name` that session's
 * then, `before` how many reports older than it were left out.
 */
export const HeldRow = obj({
	captain: WorkspaceId,
	seq: int(),
	session: SessionId,
	run: str(),
	name: str(),
	text: str(),
	heldAt: EpochMs,
	before: int(),
});

/** A report kept for a captain (see `HeldRow`). */
export type HeldRow = Static<typeof HeldRow>;

/** The most kept for one captain: so many reports, of so many characters together. Past either the oldest go. */
export const HELD_MAX = { reports: 50, characters: 200_000 } as const;

/** The captains' rows and those of the sessions they started. It checks no caller: the crew thing's methods decide. */
export const CaptainStore = captainsPlugin.local("store", {
	version: 3,
	params: {},
	members: {
		captains: queries(CaptainRow, { ofCrew: obj({ crew: CrewId }) }),
		started: queries(StartedRow, { ofSession: obj({ session: SessionId }) }),
		of: method(obj({ captain: WorkspaceId }), union([CaptainRow, nul()])),
		add: method(obj({ captain: WorkspaceId, crew: CrewId, name: str(), purpose: str(), face: str() })),
		setMade: method(obj({ captain: WorkspaceId, session: SessionId, files: Files })),
		setGreeted: method(obj({ captain: WorkspaceId })),
		setFace: method(obj({ crew: CrewId, face: str() })),
		setLimit: method(obj({ crew: CrewId, limit: int() })),
		setAbout: method(obj({ captain: WorkspaceId, about: str() })),
		remove: method(obj({ crew: CrewId })),
		addStarted: method(StartedRow),
		/** The rows of those of `sessions` that a captain started. */
		startedOf: method(obj({ sessions: arr(SessionId) }), arr(StartedRow)),
		dropStarted: method(obj({ session: SessionId })),
		/** Keeps a report as the captain's newest, once per session and run, within `HELD_MAX`. */
		hold: method(
			obj({ captain: WorkspaceId, session: SessionId, run: str(), name: str(), text: str(), heldAt: EpochMs }),
		),
		/** The oldest report kept for a captain. */
		firstHeld: method(obj({ captain: WorkspaceId }), union([HeldRow, nul()])),
		dropHeld: method(obj({ captain: WorkspaceId, seq: int() })),
		/** The captains that have reports kept. */
		heldFor: method(obj({}), arr(WorkspaceId)),
	},
});

export const CaptainsV1 = captainsPlugin.table("captains", {
	version: 1,
	columns: {
		captain: WorkspaceId,
		crew: str<CrewId>(),
		name: str(),
		purpose: str(),
		session: str<SessionId | "">(),
		files: json(union([Files, nul()]), { version: 1 }),
		greeted: bool(),
		about: str(),
	},
	key: ["captain"],
	indexes: { by_crew: ["crew"] },
});

/** Version 2: the face. */
export const CaptainsV2 = evolveTable(CaptainsV1, (t) => t.add("face", str({ default: "" })));

/** Version 3: the crew limit. */
export const Captains = evolveTable(CaptainsV2, (t) => t.add("crewLimit", int({ default: DEFAULT_LIMIT })));

export const Started = captainsPlugin.table("started", {
	version: 1,
	columns: { session: SessionId, crew: str<CrewId>(), role: str<Role | "">(), startedAt: int<EpochMs>() },
	key: ["session"],
});

const Held = captainsPlugin.table("held", {
	version: 1,
	columns: {
		captain: WorkspaceId,
		seq: int(),
		session: SessionId,
		run: str(),
		name: str(),
		text: str(),
		heldAt: int<EpochMs>(),
		before: int(),
	},
	key: ["captain", "seq"],
});

/** What is kept for captain `captain`, the oldest first. */
const heldOf = (captain: WorkspaceId) =>
	query(Held)
		.where((row) => eq(row.captain, captain))
		.orderBy((row) => row.seq, "asc");

/** Serves `CaptainStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CaptainStore, (_params, self) => {
		const captains = self.table(Captains);
		const started = self.table(Started);
		const held = self.table(Held);
		return {
			captains: self.queries(
				captains,
				{ map: (row) => row },
				{ ofCrew: ({ crew }: { crew: CrewId }) => query(Captains).where((row) => eq(row.crew, crew)) },
			),
			started: self.queries(
				started,
				{ map: (row) => row },
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Started).where((row) => eq(row.session, session)),
				},
			),
			of: ({ captain }, ctx) => self.tx(async (tx) => (await tx.get(captains, { captain })) ?? null, ctx),
			add: ({ captain, crew, name, purpose, face }, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, {
						captain,
						crew,
						name,
						purpose,
						session: "",
						files: null,
						greeted: false,
						about: "",
						face,
						crewLimit: DEFAULT_LIMIT,
					});
					return null;
				}, ctx),
			setMade: ({ captain, session, files }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { session, files });
					return null;
				}, ctx),
			setGreeted: ({ captain }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { greeted: true });
					return null;
				}, ctx),
			setFace: ({ crew, face }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { face });
					return null;
				}, ctx),
			setLimit: ({ crew, limit }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { crewLimit: limit });
					return null;
				}, ctx),
			setAbout: ({ captain, about }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { about });
					return null;
				}, ctx),
			remove: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					for await (const { captain } of tx.rows(
						captains,
						query(Captains).where((row) => eq(row.crew, crew)),
					))
						tx.deleteWhere(held, (row) => eq(row.captain, captain));
					tx.deleteWhere(captains, (row) => eq(row.crew, crew));
					return null;
				}, ctx),
			addStarted: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(started, row);
					return null;
				}, ctx),
			startedOf: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					const rows = await Promise.all(sessions.map((session) => tx.get(started, { session })));
					return rows.filter((row) => row !== undefined);
				}, ctx),
			dropStarted: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(started, { session });
					return null;
				}, ctx),
			hold: (report, ctx) =>
				self.tx(async (tx) => {
					const rows: HeldRow[] = [];
					for await (const row of tx.rows(held, heldOf(report.captain))) rows.push(row);
					if (rows.some(({ session, run }) => session === report.session && run === report.run)) return null;
					const newest = { ...report, seq: (rows.at(-1)?.seq ?? 0) + 1, before: 0 };
					rows.push(newest);
					let characters = rows.reduce((sum, { text }) => sum + text.length, 0);
					let first = 0;
					let before = rows[0]!.before;
					while (
						first < rows.length - 1 &&
						(rows.length - first > HELD_MAX.reports || characters > HELD_MAX.characters)
					) {
						const { captain, seq, text } = rows[first++]!;
						tx.delete(held, { captain, seq });
						characters -= text.length;
						before += 1 + rows[first]!.before;
					}
					tx.put(held, newest);
					// The oldest left says how many are gone.
					if (first > 0) tx.put(held, { ...rows[first]!, before });
					return null;
				}, ctx),
			firstHeld: ({ captain }, ctx) =>
				self.tx(async (tx) => (await tx.page(held, heldOf(captain), 1)).items[0] ?? null, ctx),
			dropHeld: ({ captain, seq }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(held, { captain, seq });
					return null;
				}, ctx),
			heldFor: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = new Set<WorkspaceId>();
					for await (const { captain } of tx.rows(held, query(Held))) found.add(captain);
					return [...found];
				}, ctx),
		};
	});
}
