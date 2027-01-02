// Pull requests' badge as a stand-in: that plugin's component, known by its name alone, which this one places in a row.

import { defineFacet, type PiRoamPrincipal, type PluginFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, plugin } from "@earendil-works/pi-roam/v1/web";

const PullBadge = plugin("edgardo.pulls").component<{ readonly session: SessionId; readonly working: boolean }>(
	"badge",
);

/** What a session's badge says of its other pull requests, where that isn't "+1". */
export const more = new Map<string, string>();

/** The sessions that have no pull request; every other one has. */
export const without = new Set<string>();

function Badge({ session, working }: { readonly session: SessionId; readonly working: boolean }) {
	if (without.has(session)) return null;
	return (
		<a data-pull-badge={session} data-working={String(working)} href="#pull">
			<svg aria-hidden="true" height="14" style={{ flex: "none" }} viewBox="0 0 14 14" width="14" />
			<span>#48215</span>
			<span
				data-checks="failing"
				style={{ inlineSize: 7, blockSize: 7, borderRadius: 7, background: "currentColor" }}
			/>
			<span>{more.get(session) ?? "+1"}</span>
		</a>
	);
}

export const pulls: PluginFacet<PiRoamPrincipal> = {
	name: "edgardo.pulls",
	facet: defineFacet((_host, self) => self.contribute(Components, [componentOf(PullBadge, Badge)])),
};
