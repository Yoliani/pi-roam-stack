// Which keys a session may use: those kept to the whole Pi, and those kept to a place it is in. Decided on the server
// from where the session is, never from what an agent says.

import type { Ctx, PathRow, PiRoamPrincipal, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Locate, NOT_ASKED } from "@earendil-works/pi-roam/v1";
import type { KeyRow } from "./own.ts";

/** The places session `session` is in, from Pi down to the one that holds it; none for a session that is gone. */
export async function placesOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<readonly PathRow[]> {
	const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: session });
	return located.value.kind === "ready" ? located.value.path.filter((row) => row.workspace !== session) : [];
}

/** How near `row` is to a session in `places`: the depth of its nearest place, 0 for the whole Pi, `undefined` for none. */
function nearness(row: Pick<KeyRow, "scope">, places: readonly WorkspaceId[]): number | undefined {
	const { scope } = row;
	if (scope.kind === "everywhere") return 0;
	const at = places.findLastIndex((place) => scope.places.includes(place));
	return at === -1 ? undefined : at + 1;
}

/** The keys of `rows` a session in `places` uses: of two with one name, the one kept to the nearer place. */
export function usable<Row extends Pick<KeyRow, "name" | "scope">>(
	rows: readonly Row[],
	places: readonly WorkspaceId[],
): readonly Row[] {
	const best = new Map<string, { readonly row: Row; readonly near: number }>();
	for (const row of rows) {
		const near = nearness(row, places);
		if (near !== undefined && near >= (best.get(row.name)?.near ?? 0)) best.set(row.name, { row, near });
	}
	return [...best.values()].map(({ row }) => row);
}
