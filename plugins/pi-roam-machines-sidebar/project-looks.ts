// A person's project looks, for another plugin's server code, such as the server of a phone app. A page needs none of it:
// it reads the preference.
//
// It is a remote contract only a signed-in person is let in on, so no id of a person is ever passed: code that holds it
// for somebody gets that person's looks and nobody else's. Who asks declares it anew by its name
// (`edgardo.machines.project-looks`, version 1), member for member the same.

import {
	allow,
	arr,
	constant,
	deny,
	type FacetHost,
	obj,
	PersonId,
	type PiRoamPrincipal,
	Server,
	str,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { ICON_SHAPES } from "./icon-shapes.ts";
import { type Described, drawnOf, type Kept } from "./looks.ts";
import { machinesPlugin } from "./plugin.ts";
import { Descriptions, Looks } from "./preferences.ts";

const ProjectLook = obj({
	/** The project's id on its own Pi. */
	project: str(),
	/** `icon:<name>`, `emoji:<one>`, `letters:<up to two>` or `""`, which is a folder. */
	icon: str(),
	/** One of the ten colours by name, or `""`. */
	color: str(),
	/** What the person wrote the project is for, or `""`. */
	description: str(),
	/** With `icon:<name>`, its outline as an SVG path and that path's view box; else, or not known here, both `""`. */
	shape: str(),
	box: str(),
});

export const ProjectLooks = machinesPlugin.remote("project-looks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	/**
	 * Every look the person keeps, live. A row that joins several projects takes the icon and colour of the first of its
	 * ids that has either, and the description of the first that has one.
	 */
	state: { looks: arr(ProjectLook) },
});

/** Serves `ProjectLooks` on `host`. */
export function serveProjectLooks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ProjectLooks,
		(_params, _principal, _admitted, self) => {
			// `self.get` holds as this object's principal: MyPreferences admits that person, never a supplied id.
			const looks = self.get(MyPreferences, { key: Looks.name });
			const descriptions = self.get(MyPreferences, { key: Descriptions.name });
			return {
				looks: self.derive([looks.current, descriptions.current], ([kept, described]) =>
					joinedLooks(readPreferenceValue(Looks, kept), readPreferenceValue(Descriptions, described)),
				),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "person" ? allow({ person: principal.person }) : deny("machines: only a person"),
				),
		},
	);
}

/** Both lists by project: the looks, then those with a description alone. */
function joinedLooks(looks: readonly Kept[], described: readonly Described[]) {
	const words = new Map(described.map(({ project, description }) => [project, description]));
	const withPicture = new Set(looks.map(({ project }) => project));
	const alone = described.filter(({ project }) => !withPicture.has(project));
	return [...looks, ...alone.map(({ project }) => ({ project, icon: "", color: "" }))].map(
		({ project, icon, color }) => {
			const drawn = drawnOf(icon);
			const [box, shape] = (drawn?.kind === "icon" ? ICON_SHAPES[drawn.name] : undefined) ?? ["", ""];
			return { project, icon, color, description: words.get(project) ?? "", shape, box };
		},
	);
}
