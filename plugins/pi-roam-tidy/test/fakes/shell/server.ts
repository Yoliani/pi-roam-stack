// Stands in for this repository's Shell plugin: it names the sessions a test says a command runs in, or doesn't answer.
import { arr, defineFacet, method, obj, plugin, SessionId } from "@earendil-works/pi-roam/v1";

const Running = plugin("edgardo.shell").local("running", {
	version: 1,
	params: {},
	members: { among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)) },
});

export default defineFacet((host) => {
	const told = (globalThis as { tidyTestCommands?: { sessions: Set<string>; fails: boolean } }).tidyTestCommands;
	host.serve(Running, () => ({
		among: async ({ sessions }) => {
			if (told?.fails === true) throw new Error("shell: just starting");
			return sessions.filter((session) => told?.sessions.has(session) === true);
		},
	}));
});
