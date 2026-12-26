// Quiet look's part these tests need, as it declares and serves it; this plugin knows it by its name alone.

import { defineFacet, type PiRoamPrincipal, type PluginFacet, plugin } from "@earendil-works/pi-roam/v1";

export const Covered = plugin("edgardo.look").registry<boolean, boolean>("activity-covered", { version: 1 });

export const look: PluginFacet<PiRoamPrincipal> = {
	name: "edgardo.look",
	facet: defineFacet((host) => {
		host.serve(Covered, { compose: (table) => table.some(({ value }) => value) });
	}),
};
