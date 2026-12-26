// Says which sessions an automation is still to wake, for other plugins on this server that would archive them: this
// repository's Tidy asks. It is known to them by its name (`edgardo.automations.woken`, version 1).

import { arr, type FacetHost, method, obj, type PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import { automationsPlugin } from "./plugin.ts";
import { AutomationStore } from "./store.ts";

export const Woken = automationsPlugin.local("woken", {
	version: 1,
	params: {},
	members: {
		/** Those of `sessions` that an automation is still to wake, or whose run in them is under way. */
		among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)),
	},
});

export function serveWoken(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Woken, (_params, self) => {
		const store = self.get(AutomationStore, {});
		return { among: ({ sessions }, ctx) => store.woken({ sessions }, ctx) };
	});
}
