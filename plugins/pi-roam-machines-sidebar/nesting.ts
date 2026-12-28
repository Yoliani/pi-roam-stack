// Which project stands inside which. Pure, so every rule is tested without a page.
//
// Two things put a project inside another: Pi itself has it there (a sub-project, by its place), or the person shows it
// there, which changes nothing in Pi. Pi's own comes first, on whichever machine it is so: the list never says otherwise
// of a place. What the person said is kept by the projects' ids on their own Pis, so it outlives a join, a machine that
// is away and an archived parent; while its parent can't be found, a project stands where it would without it.

import type { Member } from "./joining.ts";

/** What the person said: `project` shows inside the first of `parents` that there is. */
export type Shown = { readonly project: string; readonly parents: readonly string[] };

/** The most levels offered: a project, one inside it, and one inside that. The sidebar has no room for names below. */
export const LEVELS = 3;
/** The most kept; those said longest ago go first. */
export const MOST_SHOWN = 1_000;

type Group = readonly Member[];
export type Parent = {
	/** The key of the row it stands in: its first project's id. */
	readonly key: string;
	/** The machine whose Pi has it so, `null` this one; `undefined`: the person shows it there. */
	readonly machine: string | null | undefined;
};
export type Nest = {
	/** The row each project is in, by its key. */
	readonly keyOf: ReadonlyMap<string, string>;
	readonly parentOf: ReadonlyMap<string, Parent>;
	readonly nameOf: ReadonlyMap<string, string>;
};
export const NO_NEST: Nest = { keyOf: new Map(), parentOf: new Map(), nameOf: new Map() };

export function nest(groups: readonly Group[], shown: readonly Shown[]): Nest {
	const keyOf = new Map(groups.flatMap((group) => group.map(({ id }) => [id, group[0]!.id] as const)));
	const nameOf = new Map(groups.map(([first]) => [first!.id, first!.name]));
	const parentOf = new Map<string, Parent>();
	const above = (key: string): string[] => {
		const path = [key];
		for (let at = parentOf.get(key); at !== undefined; at = parentOf.get(at.key)) path.push(at.key);
		return path;
	};
	/** Puts `key` inside the row of `parent`, unless there is none or it would stand in itself. */
	const put = (key: string, parent: string | undefined, machine: Parent["machine"]): boolean => {
		const to = parent === undefined ? undefined : keyOf.get(parent);
		if (to === undefined || above(to).includes(key)) return false;
		parentOf.set(key, { key: to, machine });
		return true;
	};
	for (const group of groups) group.some(({ parent, machine }) => put(group[0]!.id, parent, machine));
	const said = new Map(shown.map((each) => [each.project, each.parents]));
	for (const group of groups) {
		const key = group[0]!.id;
		if (!parentOf.has(key)) group.some(({ id }) => said.get(id)?.some((parent) => put(key, parent, undefined)));
	}
	return { keyOf, parentOf, nameOf };
}

/** The keys from the top down to `key`'s own row. */
export function pathOf({ parentOf }: Nest, key: string): string[] {
	const path = [key];
	for (let at = parentOf.get(key); at !== undefined; at = parentOf.get(at.key)) path.unshift(at.key);
	return path;
}

/** The names above a project, "Shop › App"; `""` at the top. */
export const placeNames = (nest: Nest, project: string): string =>
	pathOf(nest, nest.keyOf.get(project) ?? project)
		.slice(0, -1)
		.map((key) => nest.nameOf.get(key))
		.join(" › ");

/** A project's name with those above it, for a choice among all. */
export const fullName = (nest: Nest, key: string): string =>
	[placeNames(nest, key), nest.nameOf.get(key)].filter(Boolean).join(" › ");

/** Whether one more may be made inside `key`. */
export const holdsMore = (nest: Nest, key: string): boolean => pathOf(nest, key).length < LEVELS;

/** The rows `key` may be shown in: not itself or what is in it, and no deeper than `LEVELS` with all it holds. */
export function placesFor(nest: Nest, key: string): string[] {
	const paths = [...nest.nameOf.keys()].map((each) => pathOf(nest, each));
	const own = paths.find((path) => path.at(-1) === key)?.length ?? 1;
	const height = Math.max(1, ...paths.filter((path) => path.includes(key)).map((path) => path.length - own + 1));
	return paths
		.filter((path) => !path.includes(key) && path.length + height <= LEVELS)
		.map((path) => path.at(-1)!)
		.sort((a, b) => fullName(nest, a).localeCompare(fullName(nest, b)));
}

/** What is kept once `projects`, the ones of one row, show inside the row of `parents`; none: where they are. */
export const showIn = (
	shown: readonly Shown[],
	projects: readonly string[],
	parents: readonly string[],
): { project: string; parents: string[] }[] =>
	[
		...shown.filter(({ project }) => !projects.includes(project)),
		...(parents.length === 0 ? [] : projects.map((project) => ({ project, parents }))),
	]
		.slice(-MOST_SHOWN)
		.map(({ project, parents }) => ({ project, parents: [...parents] }));

/**
 * `ids`, some of all projects, as they stand in one list: each inside the nearest above it that the list has, else at its
 * top (`""`), in the order given.
 */
export function within(nest: Nest, ids: readonly string[]): ReadonlyMap<string, readonly string[]> {
	const here = new Map<string, string>();
	for (const id of ids) {
		const key = nest.keyOf.get(id) ?? id;
		if (!here.has(key)) here.set(key, id);
	}
	const inside = new Map<string, string[]>();
	for (const id of ids) {
		const above = pathOf(nest, nest.keyOf.get(id) ?? id).slice(0, -1);
		const to = here.get(above.findLast((key) => here.has(key)) ?? "") ?? "";
		const there = inside.get(to);
		if (there === undefined) inside.set(to, [id]);
		else there.push(id);
	}
	return inside;
}

/** `id` and all that stands inside it in a list (`within`). */
export const allIn = (inside: ReadonlyMap<string, readonly string[]>, id: string): string[] => [
	id,
	...(inside.get(id) ?? []).flatMap((each) => allIn(inside, each)),
];
