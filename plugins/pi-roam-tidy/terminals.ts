// Which sessions have a terminal with a program running in it. Pi gives a plugin no such list of a session, but each
// machine lists the terminals this Pi keeps there (`KeptTerminals`), and the terminals plugin writes on each whose it
// is. The scope and that tag are the terminals plugin's own: should they change, a terminal an agent used is still seen
// in its transcript (`last-look.ts`).

import {
	type Context,
	type Ctx,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { rowsBelow } from "./facts.ts";
import { AllMachines } from "./selections.ts";

/** How long a machine may take to answer, in ms. */
const PATIENCE = 8_000;

/** The sessions with a program running in a terminal, by machine; `undefined`: it could not be asked. */
export type Running = ReadonlyMap<string, ReadonlySet<string> | undefined>;

/** Asks every machine of this Pi, or This device `alone`, which answers at once. */
export async function runningTerminals(
	keep: MachineKeep,
	alone: boolean,
	root: Ctx<PiRoamPrincipal>,
): Promise<Running> {
	const things = await root.get(Things, {});
	const scope = `pi.terminals.kept:${await things.pi({}, root)}`;
	const machines = (await rowsBelow(AllMachines.name, PI_WORKSPACE, root)).filter(
		({ kind }) => !alone || kind === ThisDevice.name,
	);
	const ask = async (row: (typeof machines)[number]): Promise<ReadonlySet<string> | undefined> => {
		const context: Context = withAbortSignal(AbortSignal.timeout(PATIENCE), root);
		try {
			const host = await reachMachine(things, keep, row.parent, row.row as never, context);
			// One that keeps no terminals has none.
			if (host?.terminals === undefined) return host === undefined ? undefined : new Set();
			const listed = await Promise.race([
				host.terminals.list(scope),
				new Promise<never>((_done, fail) => setTimeout(() => fail(new Error("too slow")), PATIENCE).unref()),
			]);
			return new Set(listed.filter(({ exitCode }) => exitCode === null).flatMap(({ tag }) => sessionIn(tag) ?? []));
		} catch {
			root.abortSignal?.throwIfAborted();
			return undefined;
		}
	};
	return new Map(await Promise.all(machines.map(async (row) => [row.row as string, await ask(row)] as const)));
}

function sessionIn(tag: unknown): string | undefined {
	const owner = typeof tag === "object" && tag !== null && "owner" in tag ? tag.owner : undefined;
	const session = typeof owner === "object" && owner !== null && "session" in owner ? owner.session : undefined;
	return typeof session === "string" ? session : undefined;
}
