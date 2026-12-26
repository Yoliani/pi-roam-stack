// The address of a pull request's tab in its session.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useLinks } from "@earendil-works/pi-roam/v1/web";
import type { PullRef } from "./contract.ts";
import { PullPane } from "./contract.web.ts";
import { pullRoute } from "./route.ts";

export function usePullHref(session: SessionId, ref: PullRef | undefined): string {
	const piece = ["~side", PullPane.part, ...pullRoute.format(ref)];
	return useLinks().href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece });
}
