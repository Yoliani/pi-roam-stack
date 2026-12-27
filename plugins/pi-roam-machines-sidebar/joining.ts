// Which projects are one project: this Pi's own and those of the other machines' Pis. Pure, so every rule is tested
// without a page. A wrong guess is the person's to undo: what they said (`Said`) goes before every rule.

/** A project of one Pi. */
export type Member = {
	/** Its id, no other's on any Pi. */
	readonly id: string;
	readonly name: string;
	/** The machine whose Pi has it; `null`: this Pi. */
	readonly machine: string | null;
	/** Its git remote (`repoOf`), where that is known. */
	readonly repo?: string | undefined;
};

/** What the person said of a project: it is in this group, or stands alone (`ALONE`). */
export type Said = { readonly project: string; readonly group: string };
export const ALONE = "";

/**
 * `members` as projects, each one's members in the order given, by name. Together are, in this order:
 *
 * 1. those the person put together;
 * 2. those with the same remote, where that leaves no doubt: two of one Pi that its person named differently are two
 *    projects, and a third of the same remote goes to the one of its name, or to neither;
 * 3. those with the same name, unless both remotes are known and differ. One whose remote isn't known goes to the only
 *    project of its name; with several, to none.
 */
export function join<M extends Member>(members: readonly M[], said: readonly Said[]): readonly (readonly M[])[] {
	const told = new Map(said.map(({ project, group }) => [project, group]));
	const alone: M[][] = [];
	const groups: M[][] = [];
	const named = new Map<string, M[]>();
	const open: M[] = [];
	for (const member of members) {
		const group = told.get(member.id);
		if (group === ALONE) alone.push([member]);
		else if (group === undefined) open.push(member);
		else {
			const there = named.get(group);
			if (there === undefined) {
				const made = [member];
				named.set(group, made);
				groups.push(made);
			} else there.push(member);
		}
	}
	const known = open.filter(({ repo }) => repo !== undefined);
	for (const member of [...known, ...open.filter(({ repo }) => repo === undefined)]) {
		const same =
			member.repo === undefined ? [] : groups.filter((group) => group.some(({ repo }) => repo === member.repo));
		const alike = groups.filter((group) => group.some((each) => sameName(each, member)));
		const byRepo = same.find((group) => alike.includes(group)) ?? (same.length === 1 ? same[0] : undefined);
		// Two of one Pi with two names were made as two.
		const fits =
			byRepo !== undefined && !byRepo.some((each) => each.machine === member.machine && !sameName(each, member));
		const free = alike.filter((group) => member.repo === undefined || group.every(({ repo }) => repo === undefined));
		const target = fits ? byRepo : same.length === 0 && free.length === 1 ? free[0] : undefined;
		if (target === undefined) groups.push([member]);
		else target.push(member);
	}
	const place = new Map(members.map((member, index) => [member, index]));
	return [...groups, ...alone]
		.map((group) => group.sort((a, b) => place.get(a)! - place.get(b)!))
		.sort((a, b) => a[0]!.name.localeCompare(b[0]!.name) || place.get(a[0]!)! - place.get(b[0]!)!);
}

const sameName = (a: Member, b: Member) => a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

/** What is said once `project` is to stand alone. */
export const apart = (said: readonly Said[], project: string): Said[] => [
	...said.filter((each) => each.project !== project),
	{ project, group: ALONE },
];

/** What is said once `all` are to be one project. */
export function together(said: readonly Said[], all: readonly string[]): Said[] {
	const group = said.find((each) => all.includes(each.project) && each.group !== ALONE)?.group ?? all[0]!;
	return [...said.filter((each) => !all.includes(each.project)), ...all.map((project) => ({ project, group }))];
}
