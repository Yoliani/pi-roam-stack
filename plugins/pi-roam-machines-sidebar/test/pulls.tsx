// Pull requests' badge as a stand-in: that plugin's component, known by its name alone, which this one places in a row.

import { defineFacet, type PiRoamPrincipal, type PluginFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, plugin } from "@earendil-works/pi-roam/v1/web";

const PullBadge = plugin("edgardo.pulls").component<{ readonly session: SessionId; readonly working: boolean }>(
	"badge",
);

function Badge({ session, working }: { readonly session: SessionId; readonly working: boolean }) {
	return (
		<a
			data-pull-badge={session}
			data-working={String(working)}
			href="#pull"
			style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem", whiteSpace: "nowrap" }}
		>
			<svg aria-hidden="true" height="14" viewBox="0 0 14 14" width="14" />
			#1234 +2
			<svg aria-hidden="true" height="6" viewBox="0 0 6 6" width="6" />
		</a>
	);
}

export const pulls: PluginFacet<PiRoamPrincipal> = {
	name: "edgardo.pulls",
	facet: defineFacet((_host, self) => self.contribute(Components, [componentOf(PullBadge, Badge)])),
};
