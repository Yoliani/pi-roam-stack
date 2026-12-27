// Where accounts can be: a person's own, or a place's connections. The page asks Pi which places the person sees and
// where they may share.
import {
	type Ctx,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	ThingsList,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type Access, type Owned, useHeldEach, useNames, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { type Connection, type ConnectionsId, ConnectionsKind, Mine } from "../contract.ts";

export type Edit = Access<typeof ConnectionsKind.contract, "edit">;
type Managing =
	| "setToolRule"
	| "search"
	| "look"
	| "add"
	| "setRule"
	| "setStandard"
	| "startSignIn"
	| "disconnect"
	| "reconnect";
/** What a person does with accounts, their own and a place's alike. */
export type Manage = Pick<Edit, Managing> & Owned;

/** Whose accounts: the person's own, a place's, or a place's that has none yet. */
export type At =
	| { readonly kind: "mine" }
	| { readonly kind: "shared"; readonly workspace: WorkspaceId; readonly thing: ConnectionsId }
	| { readonly kind: "new"; readonly workspace: WorkspaceId; readonly name: string };
export const MINE: At = { kind: "mine" };

/** Makes a place's connections when it has none yet. */
export async function settled(at: At, ctx: Ctx<PiRoamPrincipal>): Promise<Exclude<At, { kind: "new" }>> {
	if (at.kind !== "new") return at;
	const { name, workspace } = at;
	const held = await ctx.get(Workspace, { workspace });
	if (!held.makeThing) throw new Error("not allowed");
	const { thing } = await held.makeThing({ kind: ConnectionsKind.name, name, input: {} }, ctx);
	return { kind: "shared", workspace, thing: thing as ConnectionsId };
}
export async function managed(at: Exclude<At, { kind: "new" }>, ctx: Ctx<PiRoamPrincipal>) {
	if (at.kind === "mine") return ctx.get(Mine, {});
	const held = withTicks(
		await ctx.get(ConnectionsKind.contract, { workspace: at.workspace, thing: at.thing }),
		"edit",
	);
	if (!held) throw new Error("not allowed");
	return held;
}

export interface Place {
	readonly workspace: WorkspaceId;
	readonly name: string;
	/** Its connections, when it has some. */
	readonly thing: ConnectionsId | undefined;
	readonly mayShare: boolean;
	readonly connections: readonly Connection[];
}
const LIST = ["list"] as const;
const CONNECTIONS = ["connections"] as const;

/** The places this person sees, Pi first. `undefined` while they load. */
export function usePlaces(): readonly Place[] | undefined {
	const names = useNames();
	const seen = useRolePlaces(PI_WORKSPACE, { containers: true });
	const making = useRolePlaces(PI_WORKSPACE, { makes: ConnectionsKind });
	const rows = seen.kind === "ready" ? seen.rows : [];
	const lists = useHeldEach(
		ThingsList,
		rows.map(({ workspace }) => ({ workspace, kind: ConnectionsKind.name, from: "here" as const })),
		LIST,
	);
	const things = rows.flatMap(({ workspace }, index) => {
		const hold = lists[index];
		const listed = hold?.kind === "ready" ? hold.held.data.list.rows : [];
		return listed.map(({ thing, ticks }) => ({
			workspace,
			thing: thing as ConnectionsId,
			edits: ticks.includes("edit"),
		}));
	});
	const holds = useHeldEach(
		ConnectionsKind.contract,
		things.map(({ thing, workspace }) => ({ workspace, thing })),
		CONNECTIONS,
	);
	const loading = (all: readonly { readonly kind: string }[]) => all.some(({ kind }) => kind === "loading");
	if (seen.kind === "loading" || making.kind === "loading" || loading(lists) || loading(holds)) return undefined;
	const makes = new Set(making.kind === "ready" ? making.rows.map(({ workspace }) => workspace) : []);
	return [...rows]
		.sort((a, b) => a.path.length - b.path.length || a.name.localeCompare(b.name))
		.flatMap(({ kind, name, workspace }): Place[] => {
			const label = names.place(kind, name);
			const here = things.flatMap((one, index) =>
				one.workspace === workspace ? [{ ...one, hold: holds[index] }] : [],
			);
			if (here.length === 0)
				return [{ workspace, name: label, thing: undefined, mayShare: makes.has(workspace), connections: [] }];
			return here.map(({ edits, hold, thing }) => ({
				workspace,
				name: label,
				thing,
				mayShare: edits,
				connections: hold?.kind === "ready" ? hold.held.data.connections : [],
			}));
		});
}
export const atPlace = ({ thing, workspace }: Place, name: string): At =>
	thing ? { kind: "shared", workspace, thing } : { kind: "new", workspace, name };
