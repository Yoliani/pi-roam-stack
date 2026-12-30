// The panel of another machine's Pi in the page's address (`&modal=edgardo.machines.remote/<kind>/<root>/<machine>/<id>`):
// a session or a project there, so Back, a reload and a copied link work as they do for this Pi's own.

import { checkValue, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { web } from "./open.ts";

export const RemotePlace = web.modalRoute("remote");

/** As a project's id: that Pi's root, for a session in no project. */
export const NO_PROJECT = "root";

/** What the panel shows: `id` on the Pi of `machine`, which is read through this Pi's workspace `root`. */
export type RemoteRoute = {
	readonly kind: "session" | "project";
	readonly root: WorkspaceId;
	readonly machine: MachineId;
	readonly id: string;
	/** A start screen's folder there, in place of the project's own. */
	readonly folder?: string | undefined;
};

/** The piece's shape; anything may be typed into an address, so each part is checked. */
export const remoteRoute: RouteShape<RemoteRoute> = {
	parse: ([kind, root, machine, id, folder, ...inner]) => {
		if (kind !== "session" && kind !== "project") return undefined;
		if (id === undefined || checkValue(WorkspaceId, id) !== undefined) return undefined;
		if (checkValue(WorkspaceId, root) !== undefined || checkValue(MachineId, machine) !== undefined) return undefined;
		return { value: { kind, root: root as WorkspaceId, machine: machine as MachineId, id, folder }, inner };
	},
	format: ({ kind, root, machine, id, folder }) => [
		kind,
		root,
		machine,
		id,
		...(folder === undefined ? [] : [folder]),
	],
};

/** What the panel of another machine's Pi shows now. */
export function useCurrent(): string | undefined {
	const shown = useModalRouteView();
	return shown.kind === "modal-route" && shown.modalRoute.id === RemotePlace ? shown.piece[3] : undefined;
}
