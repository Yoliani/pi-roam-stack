// The projects of every machine as they are joined, and what the rest of the page knows by them (`known.ts`): for Projects
// and Chats, and for the groups of the machines.

import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { join, type Member } from "./joining.ts";
import { tellKnown } from "./known.ts";
import { nest } from "./nesting.ts";
import { Inside, Joined } from "./preferences.ts";
import { isAway, otherPis, useRemoteLists } from "./remote-list.ts";
import { Repos } from "./repos.ts";

type SessionRow = SelectionRow<WorkspaceId>;
/** A project of one Pi. */
export type Of = Member & { readonly folder?: string | undefined };

const NO_ROWS: readonly never[] = [];

type Lists = {
	readonly root: WorkspaceId;
	readonly model: RailModel;
	readonly here: MachineId | undefined;
	readonly machines: readonly { readonly machine: MachineId; readonly name: string; readonly status: string }[];
	readonly projects: readonly SessionRow[];
	/** Whether each machine has its own group. */
	readonly grouped: boolean;
};

export function useJoined({ root, model, here, machines, projects, grouped }: Lists) {
	const lists = useRemoteLists();
	const [said] = usePreference(Joined);
	const [shown] = usePreference(Inside);
	const repos = useRepos(projects);
	/** The other Pis that answered, but for this one reached another way. */
	const answers = useMemo(
		() => otherPis(machines, here, lists, [root, model.rootPath[0] ?? root]),
		[root, model.rootPath, machines, here, lists],
	);
	const joined = useMemo(() => {
		const members: Of[] = [
			...projects.map(({ row, name, parent }) => ({
				id: row,
				name,
				machine: null,
				parent,
				repo: repos.get(row),
			})),
			...answers.flatMap(({ machine, answer }) => answer.projects.map((project) => ({ ...project, machine }))),
		];
		return join(members, said);
	}, [projects, repos, answers, said]);
	const nested = useMemo(() => nest(joined, shown), [joined, shown]);
	useLayoutEffect(() => {
		tellKnown({
			root,
			here,
			machines: new Map(
				machines.map(({ machine, name, status }) => [
					machine,
					{ name, offline: isAway({ machine, name, status }, lists) },
				]),
			),
			projects: joined,
			nest: nested,
			grouped,
		});
	}, [root, here, machines, joined, nested, lists, grouped]);
	return { answers, joined, nested };
}

/** Tells the page the joined projects where nothing draws them as such; draws nothing. */
export function KnowsJoined(lists: Lists) {
	useJoined(lists);
	return null;
}

const repoCache = new Map<string, string>();

/** The git remotes of this Pi's own projects, as far as they are known: read once for each. */
function useRepos(projects: readonly SessionRow[]): ReadonlyMap<string, string> {
	const hold = useHeld(Repos, {}, NO_ROWS);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [repos, setRepos] = useState<ReadonlyMap<string, string>>(repoCache);
	const key = projects.map(({ row }) => row).join();
	useEffect(() => {
		if (held === undefined || key === "") return;
		let current = true;
		// Cast: the ids joined just above.
		const ids = key.split(",") as WorkspaceId[];
		void overlap((ctx) => held.plain.of({ projects: ids }, ctx)).then((reply) => {
			if (reply.kind !== "done") return;
			for (const { project, repo } of reply.value.repos) repoCache.set(project, repo);
			if (current) setRepos(new Map(repoCache));
		});
		return () => {
			current = false;
		};
	}, [held, key, overlap]);
	return repos;
}
