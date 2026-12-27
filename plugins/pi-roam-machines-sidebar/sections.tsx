// The sidebar's Projects and Chats, from every machine. A project stands once, however many machines have it
// (`joining.ts`), and folds open to its sessions wherever they run; every session in no project is a chat. This Pi's own
// rows are the coding app's (`RailRowView`), with their menus and marks; those of another machine's Pi are links to the
// panel that shows them (`remote-panel.tsx`). Other Pis are read beside this: one that is slow or away holds nothing up.

import { IconButton } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AddIcon, ErrorLine, useAction, useHeld, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useModalRouteHref, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useState } from "react";
import { Capped } from "./capped.tsx";
import { outside } from "./grouping.ts";
import { join, type Member } from "./joining.ts";
import { tellKnown } from "./known.ts";
import styles from "./machines.module.css";
import {
	depth,
	More,
	type NewInProject,
	PINNED,
	Place,
	railRowOf,
	Session,
	useMachineModel,
	useNewSession,
} from "./machines-section.tsx";
import { messages } from "./messages.ts";
import { useThisDevice } from "./new-elsewhere.tsx";
import { NewProjectHere, NewProjectThere } from "./new-project.tsx";
import { Joined } from "./preferences.ts";
import { openProject } from "./project-sheet.tsx";
import type { RemoteAnswer, RemoteSession } from "./remote.ts";
import { useRemoteList, useRemoteLists } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { Project as RemoteFolder, RemoteRow } from "./remote-section.tsx";
import { Repos } from "./repos.ts";
import { AllCaptains, AllProjects, AllSessions, CAPTAINS_SECTION } from "./selections.ts";

type SessionRow = SelectionRow<WorkspaceId>;
type Props = {
	readonly root: WorkspaceId;
	readonly model: RailModel;
	readonly onShows: (shows: boolean) => void;
};
/** A project of one Pi, as the section uses it. */
type Of = Member & { readonly folder?: string | undefined };
/** A session of this Pi (`own`) or of another machine's. */
type Entry = {
	readonly key: string;
	readonly touchedAt: number;
} & (
	| { readonly kind: "own"; readonly row: SessionRow }
	| { readonly kind: "remote"; readonly machine: MachineId; readonly session: RemoteSession }
);

const SLOT = "projects";
const NO_ROWS: readonly never[] = [];

export function Sections({ root, model, onShows }: Props) {
	const { t } = useMessages(messages);
	const screen = { workspace: root, screen: CodingApp };
	const machines = useMachines(root);
	const sessions = useSelection(AllSessions, screen);
	const projects = useSelection(AllProjects, screen);
	const captains = useSelection(AllCaptains, screen);
	const here = useThisDevice(root);
	const lists = useRemoteLists();
	const [said] = usePreference(Joined);
	const own = useMachineModel(model, SLOT);
	const fresh = useNewSession(root);
	const [making, setMaking] = useState<{ readonly machine: MachineId | null }>();

	const machineRows = machines.kind === "ready" ? machines.rows : NO_ROWS;
	const others = here === undefined ? NO_ROWS : machineRows.filter(({ machine }) => machine !== here);
	const projectRows = projects.kind === "ready" ? projects.rows : NO_ROWS;
	const repos = useRepos(projectRows);
	// A captain's chat and crew show in the Captains section alone, while the sidebar has it.
	const captainsShown = model.sections.some((section) => section.part === CAPTAINS_SECTION);
	const captainRows = captainsShown && captains.kind === "ready" ? captains.rows : NO_ROWS;
	const allRows = sessions.kind === "ready" ? sessions.rows : NO_ROWS;
	const rows = useMemo(
		() =>
			outside(allRows, new Set(captainRows.map(({ row }) => row as string))).filter(
				(row) => row.marks[PINNED] !== true,
			),
		[allRows, captainRows],
	);
	/** The other Pis that answered, but for this one reached another way. */
	const answers = useMemo(() => {
		const found: { readonly machine: MachineId; readonly answer: RemoteAnswer }[] = [];
		const roots = new Set<string>([root, model.rootPath[0] ?? root]);
		for (const { machine } of machineRows) {
			const answer = machine === here ? undefined : lists.get(machine)?.answer;
			if (answer === undefined || (answer.root !== undefined && roots.has(answer.root))) continue;
			if (answer.root !== undefined) roots.add(answer.root);
			found.push({ machine, answer });
		}
		return found;
	}, [root, model.rootPath, machineRows, here, lists]);

	const joined = useMemo(() => {
		const members: Of[] = [
			...projectRows.map(({ row, name }) => ({ id: row, name, machine: null, repo: repos.get(row) })),
			...answers.flatMap(({ machine, answer }) => answer.projects.map((project) => ({ ...project, machine }))),
		];
		return join(members, said);
	}, [projectRows, repos, answers, said]);
	useLayoutEffect(() => {
		tellKnown({
			root,
			here,
			machines: new Map(
				machineRows.map(({ machine, name, status }) => [machine, { name, offline: status === "unavailable" }]),
			),
			projects: joined,
			grouped: false,
		});
	}, [root, here, machineRows, joined]);

	const { inside, chats, elsewhere } = useMemo(() => {
		const projectOf = new Map(joined.flatMap((group) => group.map(({ id }) => [id, group[0]!.id] as const)));
		const inside = new Map<string, Entry[]>();
		const chats: Entry[] = [];
		// In a place that is no project, such as another plugin's: it keeps its own row.
		const elsewhere = new Map<WorkspaceId, SessionRow[]>();
		const put = <K,>(map: Map<K, Entry[]>, key: K, entry: Entry) => {
			const there = map.get(key);
			if (there === undefined) map.set(key, [entry]);
			else there.push(entry);
		};
		const seen = new Set<string>();
		for (const row of rows) {
			seen.add(row.row);
			const entry: Entry = { kind: "own", key: row.row, touchedAt: row.touchedAt, row };
			const project = projectOf.get(row.parent);
			if (row.parent === root) chats.push(entry);
			else if (project !== undefined) put(inside, project, entry);
			else elsewhere.set(row.parent, [...(elsewhere.get(row.parent) ?? []), row]);
		}
		for (const { machine, answer } of answers)
			for (const session of answer.sessions) {
				if (seen.has(session.id)) continue;
				seen.add(session.id);
				const touchedAt = Number(session.touchedAt ?? 0);
				const entry: Entry = { kind: "remote", key: session.id, touchedAt, machine, session };
				const project = session.parent === undefined ? undefined : projectOf.get(session.parent);
				if (project === undefined) chats.push(entry);
				else put(inside, project, entry);
			}
		const newest = (a: Entry, b: Entry) => b.touchedAt - a.touchedAt;
		for (const list of [chats, ...inside.values()]) list.sort(newest);
		return { inside, chats, elsewhere };
	}, [joined, rows, answers, root]);

	const loading = [sessions, projects].some(({ kind }) => kind === "loading");
	const shows = [sessions, projects].every(({ kind }) => kind === "ready" || kind === "loading");
	useLayoutEffect(() => onShows(shows), [onShows, shows]);
	if (sessions.kind === "failed") return <ErrorLine text={sessions.error} />;
	if (projects.kind === "failed") return <ErrorLine text={projects.error} />;
	if (loading || sessions.kind !== "ready" || projects.kind !== "ready") return null;
	// Not a flash of the captains' sessions while their list loads.
	if (captainsShown && captains.kind === "loading") return null;
	const byId = new Map<string, SessionRow>(projectRows.map((row) => [row.row, row]));
	return (
		<nav aria-label={t("projectsAndChats")} className={styles.sections} data-machines-ready="">
			{others.map(({ machine }) => (
				<Reads key={machine} machine={machine} root={root} />
			))}
			<Section
				action={
					<IconButton
						aria-label={t("newProject")}
						className={styles.action}
						data-new-project=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setMaking({ machine: null })}
					>
						<AddIcon />
					</IconButton>
				}
				name="projects"
				title={t("projects")}
			>
				{making === undefined ? null : making.machine === null ? (
					<NewProjectHere
						onClose={() => setMaking(undefined)}
						onElsewhere={(machine) => setMaking({ machine })}
						root={root}
					/>
				) : (
					<NewProjectThere machine={making.machine} onClose={() => setMaking(undefined)} root={root} />
				)}
				{joined.map((group) => (
					<ProjectRow
						entries={inside.get(group[0]!.id) ?? NO_ROWS}
						group={group}
						key={group[0]!.id}
						model={own}
						onNew={fresh.project}
						root={root}
						row={byId.get(group.find(({ machine }) => machine === null)?.id ?? "")}
					/>
				))}
				{[...elsewhere].map(([place, there]) => (
					<Place
						key={place}
						model={own}
						onNew={fresh.project}
						place={place}
						row={undefined}
						sessions={there}
						slot={`${SLOT}:${place}`}
					/>
				))}
				{joined.length + elsewhere.size === 0 ? <div className={styles.note}>{t("noProjects")}</div> : null}
				<More list={projects} />
			</Section>
			<Section
				action={
					here === undefined ? null : (
						<IconButton
							aria-label={t("newChat")}
							className={styles.action}
							data-new-chat=""
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								fresh.machine(here, machineRows.find(({ machine }) => machine === here)?.name ?? "")
							}
						>
							<AddIcon />
						</IconButton>
					)
				}
				name="chats"
				title={t("chats")}
			>
				<Entries entries={chats} level={0} model={own} root={root} />
				{chats.length === 0 ? <div className={styles.note}>{t("empty")}</div> : null}
				<More list={sessions} />
			</Section>
			<Away machines={others} />
			<ErrorLine text={fresh.error} />
		</nav>
	);
}

/** Keeps another machine's Pi read while the sidebar shows; draws nothing. */
function Reads({ root, machine }: { readonly root: WorkspaceId; readonly machine: MachineId }) {
	useRemoteList(root, machine);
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

function Section({
	title,
	name,
	action,
	children,
}: {
	readonly title: string;
	readonly name: string;
	readonly action: ReactNode;
	readonly children: ReactNode;
}) {
	const id = useId();
	return (
		<section aria-labelledby={id} data-sidebar-section={name}>
			<div className={styles.sectionHead}>
				<h2 className={styles.sectionTitle} id={id}>
					{title}
				</h2>
				{action}
			</div>
			{children}
		</section>
	);
}

/** One project, from every machine: this Pi's own row where it has it, else a folder of the other Pi's. */
function ProjectRow({
	group,
	row,
	entries,
	model,
	root,
	onNew,
}: {
	readonly group: readonly Of[];
	readonly row: SessionRow | undefined;
	readonly entries: readonly Entry[];
	readonly model: RailModel;
	readonly root: WorkspaceId;
	readonly onNew: NewInProject;
}) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const current = useCurrent();
	const list = (
		<>
			<Entries entries={entries} level={1} model={model} root={root} />
			{entries.length === 0 ? (
				<div className={styles.note} style={depth(1)}>
					{t("empty")}
				</div>
			) : null}
		</>
	);
	const ownRows = entries.flatMap((entry) => (entry.kind === "own" ? [entry.row] : []));
	const statuses = entries.flatMap((entry) => (entry.kind === "remote" ? [entry.session.status] : []));
	if (row !== undefined)
		return (
			<Place
				model={model}
				onNew={onNew}
				place={row.row}
				row={row}
				sessions={ownRows}
				slot={`${SLOT}:${row.row}`}
				statuses={statuses}
			>
				{list}
			</Place>
		);
	const [first] = group;
	// Cast: a member of another Pi names its machine.
	const machine = first!.machine as MachineId;
	const link = href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id: first!.id }));
	return (
		<RemoteFolder
			current={current === first!.id}
			href={link}
			inside={entries.flatMap((entry) => (entry.kind === "remote" ? [entry.session] : []))}
			onPlaces={() => openProject(first!.id)}
			project={first!}
			slot={`${SLOT}:${first!.id}`}
		>
			{list}
		</RemoteFolder>
	);
}

/** What the panel of another machine's Pi shows now. */
function useCurrent(): string | undefined {
	const shown = useModalRouteView();
	return shown.kind === "modal-route" && shown.modalRoute.id === RemotePlace ? shown.piece[3] : undefined;
}

/** Sessions of every machine, the newest first, a long list short until asked. */
function Entries({
	entries,
	level,
	model,
	root,
}: {
	readonly entries: readonly Entry[];
	readonly level: number;
	readonly model: RailModel;
	readonly root: WorkspaceId;
}) {
	const href = useModalRouteHref();
	const current = useCurrent();
	return (
		<div style={depth(level)}>
			<Capped>
				{entries.map((entry) => {
					if (entry.kind === "own")
						return {
							key: entry.key,
							keep: markOf(entry.row) !== "idle",
							row: <Session model={model} row={entry.row} />,
							older: <OnScreen model={model} row={entry.row} />,
						};
					const { machine, session } = entry;
					const row = (
						<RemoteRow
							key={entry.key}
							current={current === session.id}
							href={href(RemotePlace, remoteRoute.format({ kind: "session", root, machine, id: session.id }))}
							level={level}
							machine={machine}
							session={session}
						/>
					);
					return {
						key: entry.key,
						keep: session.status !== undefined,
						row,
						older: current === session.id ? row : null,
					};
				})}
			</Capped>
		</div>
	);
}

/** An older session's row, only while it is the one on screen: hundreds of others cost nothing. */
function OnScreen({ row, model }: { readonly row: SessionRow; readonly model: RailModel }) {
	const line = useMemo((): RailRow => railRowOf(row), [row]);
	return model.state.useSelected(line) ? <Session model={model} row={row} /> : null;
}

/** The machines whose Pi can't be read now: their sessions, as far as they are known, stay above. */
function Away({
	machines,
}: {
	readonly machines: readonly { readonly machine: MachineId; readonly name: string; readonly status: string }[];
}) {
	const { t } = useMessages(messages);
	const lists = useRemoteLists();
	return machines.map(({ machine, name, status }) => {
		const { error } = lists.get(machine) ?? {};
		if (status !== "unavailable" && error === undefined) return null;
		return (
			<div className={styles.note} data-machine-away={name} key={machine} title={error}>
				{status === "unavailable" ? t("isOffline", name) : t("notRead", name)}
			</div>
		);
	});
}
