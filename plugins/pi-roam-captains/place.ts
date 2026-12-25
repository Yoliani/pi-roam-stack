// Where a session is to work, as the agents say it: a machine by its id or name, and a folder there.

import {
	type Ctx,
	described,
	invalid,
	opt,
	type PiRoamPrincipal,
	str,
	TypedPath,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, Machines } from "@earendil-works/pi-roam/v1/environments";
import type { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";

/** The two parameters of a tool that makes a session or a captain. */
export const PLACE = {
	machine: opt(
		described(
			str({ min: 1, max: 200 }),
			'A machine\'s name or id (a row of pi__things__workspace__things({ kind: "pi__environments__machine" })).',
		),
	),
	folder: opt(described(TypedPath, "A full path on that machine that exists. Without it: a new empty folder there.")),
};

/**
 * The choice `machine` and `folder` say, among the machines let in on at `at`; `undefined` for neither: the defaults
 * decide. A folder alone is on `usual`, the machine used otherwise.
 */
export async function choiceOf(
	{ machine, folder }: { readonly machine?: string; readonly folder?: string },
	at: WorkspaceId,
	usual: MachineId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<LocationChoiceInput | undefined> {
	if (machine === undefined && folder === undefined) return undefined;
	const on = machine === undefined ? usual : await machineNamed(machine, at, ctx);
	if (on === undefined) throw invalid("args", "captains: say which `machine` the folder is on");
	return folder === undefined
		? { kind: "scratch", machine: on }
		: { kind: "folder", location: { machine: on, folder } };
}

async function machineNamed(wanted: string, at: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	// Sent only while followed: one look, then let go.
	const watch = await (await ctx.get(Machines, { workspace: at })).machines.watch(ctx);
	await watch.stop();
	const { rows } = watch.value;
	const found = rows.filter((row) => row.machine === wanted || row.name === wanted);
	if (found.length === 1) return found[0]!.machine;
	throw invalid(
		"args",
		found.length === 0
			? `captains: no machine here is "${wanted}"; there are: ${rows.map((row) => row.name).join(", ")}`
			: `captains: ${found.length} machines here are named "${wanted}": give its id`,
	);
}
