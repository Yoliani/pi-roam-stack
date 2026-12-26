// The test machine on the server: this computer's files in a folder of the test server's own, and in place of the Python
// that reads a Pi's store, the answer the test gave. Everything around that command is the plugin's own.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { contribute, defineFacet, type FolderPath, type ThingId } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv, ServerRuntime, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineGone, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { OtherMachine, Question } from "./contract.ts";
import { testMachine } from "./plugin.ts";

/** What the command reading each machine's Pi prints. */
const pis = new Map<ThingId, string>();

class OtherEnv extends NodeExecutionEnv {
	readonly #machine: ThingId;
	constructor(machine: ThingId, cwd: string) {
		super({ cwd });
		this.#machine = machine;
	}
	override exec: NodeExecutionEnv["exec"] = async (command, options, context) => {
		if (command[0] !== "python3") return super.exec(command, options, context);
		await options?.onOutput?.(pis.get(this.#machine) ?? "", context, { stream: "stdout" });
		return { ok: true, value: { exitCode: 0 } };
	};
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Question]);
	thingServer(host, OtherMachine, {
		implement: ({ thing, self }) => ({
			status: machineStatus(self, thing),
			setPi: async ({ pi }) => {
				pis.set(thing, pi);
				return null;
			},
		}),
		making: async ({ thing, input }) => void pis.set(thing, input.pi),
		deleted: async (thing, ctx) => {
			pis.delete(thing);
			await machineGone(thing, ctx);
		},
	});
	contribute(host, testMachine.id("connector"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(MachineHosts, {
			kind: OtherMachine.name,
			connect: async (machine) => {
				// Beside This device's home, in the folder the test server removes.
				const home = join(runtime.value.home, "..", "other-machines", machine) as FolderPath;
				await mkdir(home, { recursive: true });
				return {
					host: {
						env: new OtherEnv(machine, home),
						home,
						hidden: [],
						platform: "posix",
						uploads: join(home, "uploads"),
						fetch: () => Promise.reject(new Error("the test machine has no network")),
					},
					close: () => {},
				};
			},
		});
	});
});
