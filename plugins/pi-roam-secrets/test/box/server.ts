// Reaches the box through pi-env's daemon and its protocol, as an SSH host is reached, only without the SSH in between.
import { contribute, defineFacet, type FolderPath } from "@earendil-works/pi-roam/v1";
import { Connection, piEnvDaemons, RemoteExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { Box } from "./contract.ts";
import { boxPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, Box, { implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }) });
	contribute(host, boxPlugin.id("connector"), (self) => {
		self.contribute(MachineHosts, {
			kind: Box.name,
			connect: async (_machine, context) => {
				// A test may hold it up, as a machine that is slow to answer does.
				await (globalThis as { boxGate?: () => Promise<void> }).boxGate?.();
				const connection = new Connection({ command: [piEnvDaemons().local!] });
				const { home } = await connection.info(context.abortSignal);
				return {
					host: {
						env: new RemoteExecutionEnv({ connection, id: "box", cwd: "/" }),
						home: home as FolderPath,
						hidden: [],
						platform: "posix",
						uploads: "/tmp",
						fetch: () => Promise.reject(new Error("box: no requests")),
					},
					close: () => void connection.close(),
				};
			},
		});
	});
});
