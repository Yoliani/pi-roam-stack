// Tells Quiet look's Activity whether the machines say the same, so that it neither shows nor reads meanwhile. Quiet
// look need not be installed: its registry is known by its name alone, and nobody reads the contribution without it.

import { contribute, type FacetHost, type PiRoamPrincipal, plugin } from "@earendil-works/pi-roam/v1";
import { machinesPlugin } from "./plugin.ts";

/** Quiet look's `ActivityCovered` (its `contract.web.ts`): whether a part of the sidebar says what Activity says. */
const ActivityCovered = plugin("edgardo.look").registry<boolean, boolean>("activity-covered", { version: 1 });

/** Contributes to it: covered from the start, so Activity never shows for a moment while the machines load. */
export function coversActivity(host: FacetHost<PiRoamPrincipal>): (covered: boolean) => void {
	let set: (covered: boolean) => void = () => undefined;
	contribute(host, machinesPlugin.id("covers-activity"), (self) => {
		const covered = self.writable(true);
		self.contribute(ActivityCovered, covered);
		set = (value) => covered.set(value);
	});
	return (covered) => set(covered);
}
