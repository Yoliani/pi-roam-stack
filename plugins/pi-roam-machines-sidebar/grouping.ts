// Which machine each project and session shows under: a pure function, so every rule here is tested without a page.

/** A session or project as the grouping needs it. */
type Row<W extends string> = { readonly row: W; readonly parent: W };

/** A project (or another place holding sessions) under one machine, with its sessions there. */
export type PlaceGroup<W extends string, S> = { readonly place: W; readonly sessions: readonly S[] };

/** What shows under one machine; `machine: null` holds what runs on none the reader sees. */
export type MachineGroup<W extends string, M extends string, S> = {
	readonly machine: M | null;
	readonly places: readonly PlaceGroup<W, S>[];
	/** Sessions right at the root, in no project. */
	readonly loose: readonly S[];
};

/**
 * Groups `sessions` and `projects` by machine. `at` says where each one runs: an id, `null` for none, or absent while
 * unknown. Each session is in exactly one group, or in `waiting` while its machine is unknown. A project shows under
 * every machine its sessions run on; one with no sessions shows under its default machine.
 */
export function groupByMachine<W extends string, M extends string, S extends Row<W>>(input: {
	readonly root: W;
	readonly machines: readonly M[];
	readonly sessions: readonly S[];
	readonly projects: readonly W[];
	readonly at: ReadonlyMap<W, M | null>;
}): { readonly groups: readonly MachineGroup<W, M, S>[]; readonly waiting: number } {
	const { root, machines, sessions, projects, at } = input;
	const known = new Set<M | null>(machines);
	const made = new Map<M | null, { places: Map<W, S[]>; loose: S[] }>();
	for (const machine of [...machines, null]) made.set(machine, { places: new Map(), loose: [] });
	const groupOf = (machine: M | null) => made.get(known.has(machine) ? machine : null)!;
	const used = new Set<W>();
	let waiting = 0;
	for (const session of sessions) {
		if (session.parent !== root) used.add(session.parent);
		const machine = at.get(session.row);
		if (machine === undefined) {
			waiting += 1;
			continue;
		}
		const group = groupOf(machine);
		if (session.parent === root) group.loose.push(session);
		else {
			const there = group.places.get(session.parent);
			if (there === undefined) group.places.set(session.parent, [session]);
			else there.push(session);
		}
	}
	for (const project of projects) {
		const machine = at.get(project);
		if (!used.has(project) && machine !== undefined) groupOf(machine).places.set(project, []);
	}
	// Projects in their list's order (by name), then other places as their newest session comes.
	const order = new Map(projects.map((project, index) => [project, index]));
	const rank = (place: W) => order.get(place) ?? projects.length;
	const groups = [...made].map(([machine, { places, loose }]) => ({
		machine,
		places: [...places]
			.map(([place, there]) => ({ place, sessions: there }))
			.sort((a, b) => rank(a.place) - rank(b.place)),
		loose,
	}));
	return {
		groups: groups.filter(({ machine, places, loose }) => machine !== null || places.length + loose.length > 0),
		waiting,
	};
}

/** The `sessions` that are in none of `places`. */
export function outside<S extends { readonly parent: string }>(
	sessions: readonly S[],
	places: ReadonlySet<string>,
): readonly S[] {
	return places.size === 0 ? sessions : sessions.filter((session) => !places.has(session.parent));
}
