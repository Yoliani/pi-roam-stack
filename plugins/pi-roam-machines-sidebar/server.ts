// The server serves the lists the sidebar reads, reaches the owner's other machines, and relays a page to another
// Pi while it shows one of its sessions or projects. The plugin stores nothing.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner, serveSelections, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { LastLists, serveLastLists } from "./last-lists.ts";
import { AllPlaces, ByMachine, Inside, Joined, Looks } from "./preferences.ts";
import { RemoteSessions } from "./remote.ts";
import { serveRelay } from "./remote-relay.ts";
import { readRemotePi } from "./remote-server.ts";
import { serveRepos } from "./repos-server.ts";
import { AllCaptains, AllProjects, AllSessions } from "./selections.ts";

export default defineFacet((host, self) => {
	serveSelections(host, [AllSessions, AllProjects, AllCaptains]);
	serveRelay(host);
	serveRepos(host);
	serveLastLists(host);
	self.contribute(Preferences, [ByMachine, AllPlaces, Joined, Looks, Inside]);
	host.serve(
		RemoteSessions,
		({ workspace, machine }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const lists = self.get(LastLists, {});
			return {
				list: async (_args, ctx) => {
					const host = await reachMachine(things, keep.value, workspace, machine, ctx);
					if (host === undefined) return { sessions: [], projects: [], why: "This machine is not available." };
					const answer = await readRemotePi(host, ctx);
					if (answer.why === undefined) await lists.keep({ machine, answer }, ctx);
					return answer;
				},
				last: (_args, ctx) => lists.last({ machine }, ctx),
			};
		},
		{ admit: admitOwner },
	);
});
