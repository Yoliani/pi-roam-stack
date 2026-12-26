// Who could steer a captain besides the person who gave it access: whoever has a role at its place or at anything below
// it, at any depth, and whoever may change what comes down to it from above. The same lists tell when to look again.
//
// From above, a captain's prompt and tools are shaped by things such as Instructions and Skills: Pi lets people do that
// from Editor on, a session's agents from Admin on. Private stops people from above, not their things. An Admin above
// can't be shut out at all, so those are named apart (`admins`) and stop nothing.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	ShareList,
	type ShareRow,
	type Static,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";

type Root = Ctx<PiRoamPrincipal>;
export type Shared = Static<typeof ShareRow>;

/** What people write for people: it reaches a captain only when it reads it, as any text does. */
const CONTENT: ReadonlySet<string> = new Set([DocumentKind.name, BoardKind.name, WidgetKind.name]);

/** Whether person `person` is an Admin of `workspace` now: who may give roles there. */
export async function isAdminAt(person: PersonId, workspace: WorkspaceId, root: Root): Promise<boolean> {
	const key = callerKeyOf({ kind: "person", person });
	const answer = await (await root.get(Things, {})).answerOf({ workspace, thing: workspace, callerKey: key }, root);
	return answer?.ticks.includes("share") === true;
}

/** Everyone with a role at `workspace`, or on `thing` there. */
export async function rolesAt(workspace: WorkspaceId, root: Root, thing = ""): Promise<readonly Shared[]> {
	return (await now((await shares(workspace, thing, root)).list, root)).rows;
}

// Cast: `""` is the place itself.
const shares = (workspace: WorkspaceId, thing: string, root: Root) =>
	root.get(ShareList, { workspace, thing: thing as ThingId });

const now = <T>(value: Parameters<typeof until<T>>[0], root: Root) => until(value, () => true, root);

/** A list read, and how to be told once what counts of it is another. */
type Read = { readonly changed: (context: Context, act: (gone: boolean) => void) => Promise<void> };

/** Who has a role on one thing or at one place; `within`: the sessions whose own agents belong there. */
type Seen = { readonly rows: readonly Shared[]; readonly within: ReadonlySet<SessionId>; readonly from: WorkspaceId };

/** All that says who could steer captain `captain` now. */
async function around(captain: WorkspaceId, root: Root) {
	const reads: Read[] = [];
	const below: Seen[] = [];
	const above: Seen[] = [];
	const things: Seen[] = [];
	/** Reads `value`, and has a change of `key` count as one. */
	const read = async <T>(value: Parameters<typeof until<T>>[0], key: (value: T) => unknown): Promise<T> => {
		const first = await now(value, root);
		const before = JSON.stringify(key(first));
		reads.push({
			changed: async (context, act) => {
				const watching = await value.watch(context);
				const isOther = (value: T) => JSON.stringify(key(value)) !== before;
				watching.start(async (call) => {
					if (call.kind !== "value") act(true);
					else if (isOther(call.value as T)) act(false);
				});
				// Changed between the read and the watch, which starts from what is there now and tells nothing of it.
				if (isOther(watching.value as T)) act(false);
			},
		});
		return first;
	};
	const rolesOf = async (workspace: WorkspaceId, thing: string) =>
		(
			await read((await shares(workspace, thing, root)).list, ({ rows }) =>
				rows.map(({ partyKey, role, rowHere, elevation }) => [partyKey, role, rowHere, elevation?.from]),
			)
		).rows;
	const infoOf = async (workspace: WorkspaceId) =>
		read((await root.get(Workspace, { workspace })).info, (info) => [info.parent, info.present && info.private]);

	const visit = async (workspace: WorkspaceId, outside: ReadonlySet<SessionId>): Promise<void> => {
		const within = new Set([...outside, sessionOf(workspace)]);
		below.push({ rows: await rolesOf(workspace, ""), within, from: workspace });
		const list = (await root.get(ThingsList, { workspace, kind: "" as never, from: "here" })).list;
		const own = await read(list, ({ rows }) => rows.map(({ thing }) => thing));
		const { rows } = await read((await root.get(Workspace, { workspace })).children, ({ rows }) =>
			rows.map((row) => row.workspace),
		);
		await Promise.all([
			...own.rows.map(async ({ thing }) =>
				below.push({ rows: await rolesOf(workspace, thing), within, from: workspace }),
			),
			...rows.map((row) => visit(row.workspace, within)),
		]);
	};
	const info = await infoOf(captain);
	await visit(captain, new Set());
	for (let place = info.parent; place !== null; place = (await infoOf(place)).parent)
		above.push({ rows: await rolesOf(place, ""), within: new Set(), from: place });
	const list = (await root.get(ThingsList, { workspace: captain, kind: "" as never, from: "above" })).list;
	const down = await read(list, ({ rows }) => rows.map(({ thing, hidden }) => [thing, hidden]));
	await Promise.all(
		down.rows.map(async ({ thing, kind, from, hidden }) => {
			if (hidden || from === null || CONTENT.has(kind)) return;
			things.push({ rows: await rolesOf(from, thing), within: new Set(), from });
		}),
	);
	return { info, below, above, things, reads };
}

/** Whether a row counts at the place or thing it is listed for: one set there, or an elevation there. */
const isHere = ({ rowHere, elevation }: Shared) => rowHere || elevation?.from === null;

/** Those besides one person who could steer a captain, by their names. */
export type Steerers = {
	/** Whether its place is Private. */
	readonly isPrivate: boolean;
	/** With a role at its place or at anything below it. */
	readonly others: readonly string[];
	/** No Admin, and may change what comes down to it from above. */
	readonly editors: readonly string[];
	/** Admins of a place above it: nothing shuts them out. */
	readonly admins: readonly string[];
};

/** Who besides `person` could steer captain `captain`, whose chat is `chat`. */
export async function steerersOf(
	captain: WorkspaceId,
	person: PersonId,
	chat: SessionId,
	root: Root,
): Promise<Steerers> {
	const { info, below, above, things } = await around(captain, root);
	const others = new Map<string, string>();
	const editors = new Map<string, string>();
	const admins = new Map<string, string>();
	const add = (to: Map<string, string>, { partyKey, name, unnamed }: Shared) =>
		to.set(partyKey, unnamed || name === "" ? "?" : name);
	const isOwn = ({ party }: Shared, within: ReadonlySet<SessionId>) =>
		(party.kind === "person" && party.person === person) ||
		(party.kind === "agent" && (party.session === chat || within.has(party.session)));
	for (const { rows, within } of below)
		for (const row of rows) if (isHere(row) && !isOwn(row, within)) add(others, row);
	for (const { rows, within } of above)
		for (const row of rows) {
			if (!isHere(row) || isOwn(row, within)) continue;
			if (row.role === "admin") add(admins, row);
			else if (row.role === "editor" && row.party.kind !== "agent") add(editors, row);
		}
	for (const { rows, within, from } of things)
		for (const row of rows) {
			if (!isHere(row) || isOwn(row, within) || admins.has(row.partyKey)) continue;
			// Who made a thing is Admin of it, and stays so without a role at its place.
			const may = row.role === "admin" || (row.role === "editor" && row.party.kind !== "agent");
			if (!may || (row.party.kind === "person" && (await isAdminAt(row.party.person, from, root)))) continue;
			add(editors, row);
		}
	const names = (of: Map<string, string>) => [...of.values()].sort();
	return {
		isPrivate: info.present && info.private,
		others: names(others),
		editors: names(editors),
		admins: names(admins),
	};
}

/**
 * Calls `act` once as what `steerersOf` reads for `captain` is watched, and at each change of it, until `context` ends or
 * the captain is archived or gone.
 */
export async function onSteerers(
	host: ServerRuntime["host"],
	captain: WorkspaceId,
	act: () => Promise<unknown>,
	context: Context,
): Promise<void> {
	while (context.abortSignal?.aborted !== true) {
		// Every change may bring another place or thing to watch: all are read and watched anew.
		const scope = withCancel(context);
		const change = Promise.withResolvers<void>();
		try {
			await host.root(async (root) => {
				const { reads } = await around(captain, root);
				await Promise.all(reads.map(({ changed }) => changed(root, () => change.resolve())));
				await act();
				await Promise.race([change.promise, untilAborted(root)]);
			}, scope.context);
		} finally {
			scope.cancel();
		}
	}
}
