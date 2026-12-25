// One row per captain, keyed by its place: its crew thing, what its make was given, its chat once made, and its line.

import {
	bool,
	eq,
	evolveTable,
	type FacetHost,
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
import { CrewId, Files } from "./contract.ts";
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
});

/** A captain as stored (see `CaptainRow`). */
export type CaptainRow = Static<typeof CaptainRow>;

/** The captains' rows. It checks no caller: the crew thing's methods decide. */
export const CaptainStore = captainsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		captains: queries(CaptainRow, { ofCrew: obj({ crew: CrewId }) }),
		of: method(obj({ captain: WorkspaceId }), union([CaptainRow, nul()])),
		add: method(obj({ captain: WorkspaceId, crew: CrewId, name: str(), purpose: str(), face: str() })),
		setMade: method(obj({ captain: WorkspaceId, session: SessionId, files: Files })),
		setGreeted: method(obj({ captain: WorkspaceId })),
		setFace: method(obj({ crew: CrewId, face: str() })),
		setAbout: method(obj({ captain: WorkspaceId, about: str() })),
		remove: method(obj({ crew: CrewId })),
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
const Captains = evolveTable(CaptainsV1, (t) => t.add("face", str({ default: "" })));

/** Serves `CaptainStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CaptainStore, (_params, self) => {
		const captains = self.table(Captains);
		return {
			captains: self.queries(
				captains,
				{ map: (row) => row },
				{ ofCrew: ({ crew }: { crew: CrewId }) => query(Captains).where((row) => eq(row.crew, crew)) },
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
		};
	});
}
