// Starting programs on a machine from the server, as a place reaches it: This device plainly, others over Pi's connection.

import type { PiRoamPrincipal, Self, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { type Launch, launchHere } from "../acp/launch.ts";
import { launchOn } from "../runs.ts";

export function machinesOf(self: Self<PiRoamPrincipal>) {
	const things = self.get(Things, {});
	const device = self.get(OneThing, { kind: ThisDevice.name });
	const connections = self.registry(MachineConnections);
	return {
		/** This device. */
		device: (): string | null => device.thing.value,
		launchAt: (workspace: WorkspaceId, machine: string): Launch =>
			machine === device.thing.value ? launchHere : launchOn(things, () => connections.value, workspace, machine),
	};
}
