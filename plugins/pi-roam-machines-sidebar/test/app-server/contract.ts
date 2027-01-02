// What stands for a phone app's server, and the machines plugin's contract declared anew, member for member: this
// plugin imports nothing outside its folder.

import { arr, obj, PersonId, plugin, Server, str } from "@earendil-works/pi-roam/v1";
import { testApp } from "./plugin.ts";

const look = obj({
	project: str(),
	icon: str(),
	color: str(),
	description: str(),
	shape: str(),
	box: str(),
});

export const ProjectLooks = plugin("edgardo.machines").remote("project-looks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { looks: arr(look) },
});

/** What the app's own page holds. */
export const Phone = testApp.remote("phone", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { looks: arr(look) },
});
