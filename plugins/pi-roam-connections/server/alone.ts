// Whose chat a session is: the one person in it, or nobody. A personal account can be used there by that person's
// agents only. Everything here comes from Pi's own list of who has access, never from a page or an agent, and whoever
// doesn't fit counts as someone else.
import {
	arr,
	type FacetHost,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	SessionId,
	ShareList,
	type ShareRow,
	str,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { RolePersons } from "@earendil-works/pi-roam/v1/server";
import { connectionsPlugin } from "../plugin.ts";

export const Alone = connectionsPlugin.local("alone", {
	version: 1,
	params: { session: SessionId },
	members: {
		/** The one person the session belongs to, `""` when there are others or nobody was put there. */
		person: str<PersonId | "">(),
		/** The same, read anew: what a call is decided by. */
		now: method(obj({}), str<PersonId | "">()),
		/** Everyone who can open the session, as far as the list shows them. */
		open: arr(PersonId),
	},
});

type Row = Pick<ShareRow, "party" | "role" | "from" | "owner" | "rowHere">;

/**
 * Admins of the whole Pi are present in every session, so that alone doesn't count; a role given to them at the
 * session does. `roles`: everyone with a role at the session or on a thing in it, and Pi's owners.
 */
export function aloneIn(session: SessionId, rows: readonly Row[], roles: readonly PersonId[]): PersonId | "" {
	const own = peopleOf(rows);
	const [person] = own;
	if (person === undefined || own.length > 1) return "";
	// An owner's own row hangs on Pi itself: where Pi is, as the rows name it.
	const pi = rows.find(({ owner }) => owner)?.from;
	const everywhere = ({ from, owner, role, rowHere }: Row) =>
		!rowHere && (owner || (role === "admin" && from !== null && from === pi));
	for (const row of rows) {
		const { party } = row;
		if (party.kind === "person" && party.person === person) continue;
		if (party.kind === "agent" && party.session === session) continue;
		if (!everywhere(row)) return "";
	}
	const owners = new Set(rows.flatMap(({ owner, party }) => (owner && party.kind === "person" ? [party.person] : [])));
	return roles.every((one) => one === person || owners.has(one)) ? person : "";
}
const peopleOf = (rows: readonly Row[]) =>
	rows.flatMap(({ party, rowHere }) => (rowHere && party.kind === "person" ? [party.person] : []));

export function serveAlone(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Alone, ({ session }, self) => {
		const workspace: WorkspaceId = session;
		const { list } = self.get(ShareList, { workspace, thing: "" as ThingId });
		const roles = self.get(RolePersons, { workspace }).persons;
		const nobody = { person: "" as PersonId | "", open: [] as PersonId[] };
		const shown = self.writable(nobody);
		const read = ({ moreAfter, rows }: { moreAfter: unknown; rows: readonly Row[] }) => ({
			person: moreAfter ? ("" as const) : aloneIn(session, rows, roles.value),
			open: rows.flatMap(({ party }) => (party.kind === "person" ? [party.person] : [])),
		});
		let rows: Parameters<typeof read>[0] | undefined;
		self.on(roles, () => void (rows && shown.set(read(rows))));
		self.onLive(async (ctx) => {
			// The list is only there while somebody follows it.
			try {
				await until(
					list,
					(now) => {
						rows = now;
						shown.set(read(now));
						return false;
					},
					ctx,
				);
			} finally {
				rows = undefined;
				shown.set(nobody);
			}
		});
		return {
			person: self.derive([shown], ([now]) => now.person),
			open: self.derive([shown], ([now]) => now.open),
			now: async (_args, ctx) => read(await until(list, () => true, ctx)).person,
		};
	});
}
