// Serves `HarnessesHere`: the machines are read as the caller, so each sees only theirs, and asked by the server.

import { homedir } from "node:os";
import {
	type Admission,
	type AdmitSelf,
	allow,
	contribute,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, Machines, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { type Launch, launchHere, withLoginPath } from "../acp/launch.ts";
import { harnessesPlugin } from "../plugin.ts";
import { launchOn } from "../runs.ts";
import { askScript, HarnessesHere, type MachineHarnesses, readAnswer } from "./here.ts";

/** How long an answer serves: longer where all is well. */
const READY_MS = 10 * 60_000;
const OTHER_MS = 20_000;
/** How long a machine may take: a harness may ask its own service. */
const ASK_MS = 30_000;

type Harnesses = MachineHarnesses["harnesses"];

/** Runs the script through `launch` and reads what it said until its end, or until the time is over. */
export async function ask(launch: Launch, folder: string): Promise<Harnesses> {
	let printed = "";
	const out = new TextDecoder();
	const pipe = await launch(withLoginPath(["/bin/sh", "-c", askScript()]), folder, {
		stdout: (bytes) => {
			printed += out.decode(bytes, { stream: true });
		},
		stderr: () => {},
	});
	pipe.closeStdin();
	const late = setTimeout(() => pipe.close(), ASK_MS);
	await pipe.exited.catch(() => {});
	clearTimeout(late);
	return readAnswer(printed);
}

type In = { readonly granted: "ask"[] };
const PRESENT: Admission<In> = allow({ granted: ["ask"] });
const NOT_HERE: Admission<never> = deny("harnesses: not present in this workspace");

function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<In>> {
	return self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([given]) =>
		Object.hasOwn(given, workspace) ? PRESENT : NOT_HERE,
	);
}

export function serveHere(host: FacetHost<PiRoamPrincipal>): void {
	const kept = new Map<MachineId, { readonly until: number; readonly answer: Promise<Harnesses> }>();
	let machines: (() => MachineKeep) | undefined;
	contribute(host, harnessesPlugin.id("machines"), (self) => {
		const connections = self.registry(MachineConnections);
		machines = () => connections.value;
	});
	host.serve(
		HarnessesHere,
		({ workspace }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const device = self.get(OneThing, { kind: ThisDevice.name });
			const askNow = (machine: MachineId): Promise<Harnesses> => {
				const isHere = machine === (device.thing.value as string);
				const keep = machines;
				if (!isHere && keep === undefined) return Promise.resolve([]);
				const launch = isHere ? launchHere : launchOn(things, keep!, workspace, machine);
				return ask(launch, isHere ? homedir() : "~");
			};
			const answerOf = (machine: MachineId, again: boolean): Promise<Harnesses> => {
				const known = kept.get(machine);
				if (known !== undefined && Date.now() < known.until && !again) return known.answer;
				const answer = askNow(machine);
				const entry = { until: Date.now() + ASK_MS, answer };
				kept.set(machine, entry);
				answer.then(
					(found) => {
						const isWell = found.length > 0 && found.every(({ is }) => is === "ready");
						if (kept.get(machine) === entry)
							kept.set(machine, { until: Date.now() + (isWell ? READY_MS : OTHER_MS), answer });
					},
					() => kept.delete(machine),
				);
				return answer;
			};
			return {
				look: async ({ again }, ctx) => {
					const watch = await (await ctx.get(Machines, { workspace })).machines.watch(ctx);
					const { rows } = watch.value;
					await watch.stop();
					const mine = rows.filter(
						({ access, agentsWork, status }) => status === "ready" && (access === "use" || agentsWork),
					);
					const asked = await Promise.all(
						mine.map(async ({ machine, name }) => {
							const harnesses = await answerOf(machine, again).catch(() => []);
							return harnesses.length === 0 ? [] : [{ machine, name, harnesses: [...harnesses] }];
						}),
					);
					return asked.flat();
				},
			};
		},
		{ admit: admitPresent },
	);
}
