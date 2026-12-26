// Stands in for this repository's Automations plugin: it names the sessions a test says it is to wake.
import { arr, defineFacet, method, obj, plugin, SessionId } from "@earendil-works/pi-roam/v1";

const Woken = plugin("edgardo.automations").local("woken", {
	version: 1,
	params: {},
	members: { among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)) },
});

export default defineFacet((host) => {
	const told = (globalThis as { tidyTestWakes?: { sessions: Set<string> } }).tidyTestWakes;
	host.serve(Woken, () => ({
		among: async ({ sessions }) => sessions.filter((session) => told?.sessions.has(session) === true),
	}));
});
