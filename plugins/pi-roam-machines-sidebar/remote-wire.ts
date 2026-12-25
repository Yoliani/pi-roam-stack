// A page's own connection to another Pi, through this one's relay (`remote-relay.ts`): what the page asks first.

import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { machinesPlugin } from "./plugin.ts";

/** Where the relay answers: a page's connection (`<WIRE_PATH>/<ticket>`), and the other Pi's own addresses. */
export const WIRE_PATH = "/x/edgardo.machines/wire";
export const THERE_PATH = "/x/edgardo.machines/there";

/** The way to the Pi `server` names at Radius. Owner only: whoever holds a ticket is that Pi's owner there. */
export const RemoteWire = machinesPlugin.remote("remote-wire", {
	version: 1,
	params: { server: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * Signs in at that Pi. `ticket` opens one connection to it within a minute; `there` stands for its origin in the
		 * addresses it answers for files and terminals (`/x/…`), for a day.
		 */
		open: method(obj({}), obj({ ticket: str(), there: str() })),
	},
});
