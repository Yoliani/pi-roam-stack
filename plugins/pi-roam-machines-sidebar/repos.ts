// The git remotes of this Pi's own projects, for the page: read once, from the projects' folders on their machines.
// Owner only, as the other machines' projects are.

import { arr, method, obj, Server, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { machinesPlugin } from "./plugin.ts";

export const Repos = machinesPlugin.remote("repos", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Those of `projects` whose folder is the top of a repository with a remote. */
		of: method(
			obj({ projects: arr(WorkspaceId, { max: 1_000 }) }),
			obj({ repos: arr(obj({ project: WorkspaceId, repo: str() })) }),
		),
	},
});
