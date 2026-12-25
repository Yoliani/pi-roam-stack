// The server: reads the agents' limits through their CLIs when a page asks, for the owner alone.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { READERS } from "./cli.ts";
import { Usage } from "./contract.ts";
import { Readings } from "./readings.ts";

export default defineFacet((host) => {
	const readings = new Readings(READERS);
	host.serve(Usage, () => ({ read: ({ agent, maxAge }) => readings.read(agent, maxAge) }), { admit: admitOwner });
});
