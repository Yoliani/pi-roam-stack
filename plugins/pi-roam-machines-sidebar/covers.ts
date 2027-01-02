// Tells Quiet look's Activity whether the groups by machine say the same, so that it neither shows nor reads meanwhile.
// Beside Projects and Chats it shows: its counts say what the lists don't. Quiet look need not be installed: its registry is known by its name alone, and nobody reads the contribution without it.

import { contribute, type FacetHost, type PiRoamPrincipal, plugin } from "@earendil-works/pi-roam/v1";
import { web } from "./open.ts";
import { machinesPlugin } from "./plugin.ts";

/** Quiet look's `ActivityCovered` (its `contract.web.ts`): whether a part of the sidebar says what Activity says. */
const ActivityCovered = plugin("edgardo.look").registry<boolean, boolean>("activity-covered", { version: 1 });

/**
 * Whether the lists here end with the archived sessions (`edgardo.machines.has-archived`, version 1): this repository's
 * Tidy reads it by its name, and leaves out its own row of them.
 */
export const HasArchived = web.registry<boolean, boolean>("has-archived", { version: 1 });

/** Says so, from the start: nothing stands twice for a moment while the page loads. */
export function hasArchived(host: FacetHost<PiRoamPrincipal>): (has: boolean) => void {
	host.serve(HasArchived, { compose: (table) => [...table].some(({ value }) => value) });
	let set: (has: boolean) => void = () => undefined;
	contribute(host, machinesPlugin.id("has-archived"), (self) => {
		const has = self.writable(true);
		self.contribute(HasArchived, has);
		set = (value) => has.set(value);
	});
	return (has) => set(has);
}

/** Contributes to it: covered from the start, so Activity never shows for a moment before what is chosen is known. */
export function coversActivity(host: FacetHost<PiRoamPrincipal>): (covered: boolean) => void {
	let set: (covered: boolean) => void = () => undefined;
	contribute(host, machinesPlugin.id("covers-activity"), (self) => {
		const covered = self.writable(true);
		self.contribute(ActivityCovered, covered);
		set = (value) => covered.set(value);
	});
	return (covered) => set(covered);
}
