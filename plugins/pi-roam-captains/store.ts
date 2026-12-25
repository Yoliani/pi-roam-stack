// One row per captain, keyed by its place: its crew thing, what its make was given, its chat once made, its line and its
// crew limit. And one per session a captain started: its role and when it was started.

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

/** A captain as stored; `session` is `""` until its chat is made, `greeted` whether its purpose reached that chat. */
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

/** The captains' rows and those of the sessions they started. It checks no caller: the crew thing's methods decide. */
export const CaptainStore = captainsPlugin.local("store", {
	version: 2,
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
	},
});

const CaptainsV1 = captainsPlugin.table("captains", {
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
const Captains = evolveTable(CaptainsV2, (t) => t.add("crewLimit", int({ default: DEFAULT_LIMIT })));

const Started = captainsPlugin.table("started", {
	version: 1,
	columns: { session: SessionId, crew: str<CrewId>(), role: str<Role | "">(), startedAt: int<EpochMs>() },
	key: ["session"],
});

/** Serves `CaptainStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CaptainStore, (_params, self) => {
		const captains = self.table(Captains);
		const started = self.table(Started);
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
		};
	});
}
