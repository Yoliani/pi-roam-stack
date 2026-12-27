// The git remotes of this Pi's own projects: each project's default folder, on its machine, through the connection Pi
// keeps to it. A machine that is slow or away only leaves its projects without one.

import { type FacetHost, type PiRoamPrincipal, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { admitOwner, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { readRepo } from "./repo.ts";
import { Repos } from "./repos.ts";

/** How long one project's machine may take, in ms. */
const PATIENCE = 6_000;

export function serveRepos(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Repos,
		(_params, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			return {
				of: async ({ projects }, ctx) => {
					const found = await Promise.all(
						projects.map(async (project) => {
							const context = withAbortSignal(AbortSignal.timeout(PATIENCE), ctx);
							try {
								const { location } = await nearestDefaults(project, ctx);
								if (location?.kind !== "folder") return [];
								const { machine, folder } = location.location;
								const at = await reachMachine(things, keep.value, project, machine, context);
								if (at === undefined) return [];
								const repo = await readRepo(folder, async (path) => {
									const text = await at.env.readTextFile(path, context);
									return text.ok ? text.value : undefined;
								});
								return repo === undefined ? [] : [{ project, repo }];
							} catch {
								ctx.abortSignal?.throwIfAborted();
								return [];
							}
						}),
					);
					return { repos: found.flat() };
				},
			};
		},
		{ admit: admitOwner },
	);
}
