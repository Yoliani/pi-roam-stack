// The person's own groups of their captains, as data: which captains each one shows, and what each change makes of
// them. A group is there for its captains: once the last one leaves, it is gone. One whose captains are all archived
// isn't shown, and is there again with the first one restored. The order inside a group is the list's own (`order.ts`).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AWAY_MAX } from "./order.ts";

/** A group as it is kept: its captains in no order that counts, those archived among them. */
export type CaptainGroup = { id: string; name: string; captains: WorkspaceId[] };
export type Groups = readonly CaptainGroup[];
type Captains = readonly WorkspaceId[];

/** The most characters a person types for a group's name. */
export const GROUP_NAME_MAX = 60;

/** A part of the list: a group and its captains, or those in none (`null`), which stand last. */
export type Part<Row> = { readonly group: CaptainGroup | null; readonly rows: readonly Row[] };

/** `rows` in their groups, only those with a captain; alone and with no group: the list is one, without labels. */
export function inGroups<Row extends { readonly row: WorkspaceId }>(
	rows: readonly Row[],
	groups: Groups,
): readonly Part<Row>[] {
	const groupOf = membership(groups);
	const parts: Part<Row>[] = groups.map((group) => ({
		group,
		rows: rows.filter(({ row }) => groupOf.get(row) === group),
	}));
	return [...parts, { group: null, rows: rows.filter(({ row }) => !groupOf.has(row)) }].filter(
		(part) => part.rows.length > 0,
	);
}

/** Each captain's group; the first, should two name it. */
function membership(groups: Groups): ReadonlyMap<WorkspaceId, CaptainGroup> {
	const groupOf = new Map<WorkspaceId, CaptainGroup>();
	for (const group of groups) for (const id of group.captains) if (!groupOf.has(id)) groupOf.set(id, group);
	return groupOf;
}

/** What was typed as a name, on one line; `""` if nothing in it can be seen. */
export function groupName(typed: string): string {
	const name = typed.normalize("NFC").replace(/\s+/gu, " ").trim();
	return /[^\s\p{C}\p{M}]/u.test(name) ? name : "";
}

/** Whether two names read the same. */
export const sameName = (a: string, b: string) => groupName(a).toLocaleLowerCase() === groupName(b).toLocaleLowerCase();

/** Puts `captain` in group `to` (`null`: in none). A group that has gone meanwhile changes nothing. */
export function putIn(groups: Groups, shown: Captains, captain: WorkspaceId, to: string | null): CaptainGroup[] {
	if (to !== null && !groups.some(({ id }) => id === to)) return [...groups];
	return tidy(
		groups.map((group) => {
			const others = group.captains.filter((each) => each !== captain);
			return { ...group, captains: group.id === to ? [...others, captain] : others };
		}),
		shown,
	);
}

/** Puts `captain` in a new group, the last one; in the one there is, if one has that name already. */
export function putInNew(
	groups: Groups,
	shown: Captains,
	captain: WorkspaceId,
	{ id, name }: { readonly id: string; readonly name: string },
): CaptainGroup[] {
	const there = groups.find((group) => sameName(group.name, name));
	return there === undefined
		? putIn([...groups, { id, name, captains: [] }], shown, captain, id)
		: putIn(groups, shown, captain, there.id);
}

/** Names group `id` anew. Another of that name, which the person can't see as its captains are archived, joins it. */
export function renamed(groups: Groups, id: string, name: string): CaptainGroup[] {
	const same = groups.filter((group) => group.id !== id && sameName(group.name, name));
	return groups
		.filter((group) => !same.includes(group))
		.map((group) =>
			group.id === id
				? { ...group, name, captains: [...group.captains, ...same.flatMap(({ captains }) => captains)] }
				: group,
		);
}

/** Without group `id`: its captains are in none. */
export const withoutGroup = (groups: Groups, id: string): CaptainGroup[] => groups.filter((group) => group.id !== id);

/** Moves group `id` past the next one of those `visible`, `by` 1 down or -1 up. */
export function movedGroup(groups: Groups, visible: readonly string[], id: string, by: 1 | -1): CaptainGroup[] {
	const group = groups.find((each) => each.id === id);
	const past = visible[visible.indexOf(id) + by];
	const rest = groups.filter((each) => each !== group);
	const at = rest.findIndex((each) => each.id === past);
	if (group === undefined || at === -1) return [...groups];
	return rest.toSpliced(by === 1 ? at + 1 : at, 0, group);
}

/**
 * Only groups with a captain, each captain once, and of the captains that aren't `shown` the newest `AWAY_MAX`: a
 * deleted one can't be told from an archived one, as in the order.
 */
function tidy(groups: Groups, shown: Captains): CaptainGroup[] {
	const listed = new Set(shown);
	const groupOf = membership(groups);
	const away = new Set(
		[...groupOf.keys()]
			.filter((id) => !listed.has(id))
			.sort()
			.slice(-AWAY_MAX),
	);
	return groups
		.map((group) => ({
			...group,
			captains: [...new Set(group.captains)].filter(
				(id) => groupOf.get(id) === group && (listed.has(id) || away.has(id)),
			),
		}))
		.filter(({ captains }) => captains.length > 0);
}
