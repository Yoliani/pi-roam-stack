// The sidebar's Projects and Chats, from every machine. A project stands once, however many machines have it
// (`joining.ts`), and folds open to its sessions wherever they run; every session in no project is a chat. This Pi's own
// rows are the coding app's (`RailRowView`), with their menus and marks; those of another machine's Pi are links to the
// panel that shows them (`remote-panel.tsx`). Other Pis are read beside this: one that is slow or away holds nothing up.

import { IconButton } from "@earendil-works/elanor-react";
import { type ArchivedRow, type SelectionRow, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ComputerIcon,
	ErrorLine,
	LanIcon,
	type PagedHold,
	useAction,
	useArchived,
	useHeld,
	useMessages,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useModalRouteHref, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useState } from "react";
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
import { openMachines } from "./machines-sheet.tsx";
import { messages } from "./messages.ts";
import { useStartElsewhere, useThisDevice } from "./new-elsewhere.tsx";
import { NewIn } from "./new-in.tsx";
import { NewProjectHere, NewProjectThere } from "./new-project.tsx";
import { type Archive, type Away, Older } from "./older.tsx";
import { Joined } from "./preferences.ts";
import { openProject } from "./project-sheet.tsx";
import type { RemoteAnswer, RemoteSession } from "./remote.ts";
import { useRemoteList, useRemoteLists } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { Project as RemoteFolder, RemoteRow } from "./remote-section.tsx";
import { Repos } from "./repos.ts";
import { SectionMenu } from "./section-menu.tsx";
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
/** The key of what is archived in no project. */
const CHATS = "";
/** The most archived rows of this Pi read for the lists: Pi's own Archive has the rest. */
const ARCHIVED_MAX = 1_000;

/** Reads this Pi's archive on, page by page, once something asks; `undefined`: all of it is there. */
function useMoreArchived(archived: PagedHold<ArchivedRow>): (() => void) | undefined {
	const { run } = useAction();
	const ready = archived.kind === "ready" && archived.moreAfter ? archived : undefined;
	const more = ready?.more;
	const count = ready?.rows.length ?? 0;
	// Another function for each page, so whoever asks asks again.
	return useMemo(
		() => (more === undefined || count === 0 || count >= ARCHIVED_MAX ? undefined : () => void run(more)),
		[more, count, run],
	);
}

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
	const elsewhereStart = useStartElsewhere(root);
	const restFold = useState(false);
	const archived = useArchived(root, { screen: CodingApp });
	const archivedRows = archived.kind === "ready" ? archived.rows : NO_ROWS;
	const moreArchived = useMoreArchived(archived);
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
				machineRows.map(({ machine, name, status }) => [
					machine,
					{ name, offline: status === "unavailable" || lists.get(machine)?.error !== undefined },
				]),
			),
			projects: joined,
			grouped: false,
		});
	}, [root, here, machineRows, joined, lists]);

	const { inside, chats, elsewhere, away, rest } = useMemo(() => {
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
		const away = new Map<string, Away[]>();
		const rest: Away[] = [];
		const theirs = new Set<string>(captainRows.map(({ row }) => row));
		const store = (project: string | undefined, each: Away) => {
			if (project === undefined) return void rest.push(each);
			const there = away.get(project);
			if (there === undefined) away.set(project, [each]);
			else there.push(each);
		};
		for (const row of archivedRows) {
			// A captain's crew is in its own list.
			if (theirs.has(row.parent)) continue;
			const isSession = row.kind === SessionWorkspace.name;
			const each: Away = { kind: "own", key: row.workspace, at: row.archivedAt, row };
			store(!isSession ? undefined : row.parent === root ? CHATS : projectOf.get(row.parent), each);
		}
		for (const { machine, answer } of answers)
			for (const session of answer.archived ?? []) {
				if (seen.has(session.id)) continue;
				seen.add(session.id);
				const project = session.parent === undefined ? undefined : projectOf.get(session.parent);
				const each: Away = { kind: "remote", key: session.id, at: Number(session.archivedAt), machine, session };
				store(project ?? CHATS, each);
			}
		for (const list of [rest, ...away.values()]) list.sort((a, b) => b.at - a.at);
		const newest = (a: Entry, b: Entry) => b.touchedAt - a.touchedAt;
		for (const list of [chats, ...inside.values()]) list.sort(newest);
		return { inside, chats, elsewhere, away, rest };
	}, [joined, rows, answers, root, archivedRows, captainRows]);

	const loading = [sessions, projects].some(({ kind }) => kind === "loading");
	const shows = [sessions, projects].every(({ kind }) => kind === "ready" || kind === "loading");
	useLayoutEffect(() => onShows(shows), [onShows, shows]);
	if (sessions.kind === "failed") return <ErrorLine text={sessions.error} />;
	if (projects.kind === "failed") return <ErrorLine text={projects.error} />;
	if (loading || sessions.kind !== "ready" || projects.kind !== "ready") return null;
	// Not a flash of the captains' sessions while their list loads.
	if (captainsShown && captains.kind === "loading") return null;
	const machinesChoice = { id: "machines", words: t("machinesMenu"), icon: <LanIcon />, run: openMachines };
	const archiveOf = (rows: readonly Away[] | undefined): Archive => ({ rows: rows ?? NO_ROWS, more: moreArchived });
	const byId = new Map<string, SessionRow>(projectRows.map((row) => [row.row, row]));
	return (
		<nav aria-label={t("projectsAndChats")} className={styles.sections} data-machines-ready="">
			{others.map(({ machine }) => (
				<Reads key={machine} machine={machine} root={root} />
			))}
			<Section
				action={
					<>
						<SectionMenu choices={[machinesChoice]} section="projects" sessions={NO_ROWS} title={t("projects")} />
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
					</>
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
						archive={archiveOf(away.get(group[0]!.id))}
						entries={inside.get(group[0]!.id) ?? NO_ROWS}
						group={group}
						key={group[0]!.id}
						model={own}
						onNew={fresh.direct}
						root={root}
						row={byId.get(group.find(({ machine }) => machine === null)?.id ?? "")}
					/>
				))}
				{[...elsewhere].map(([place, there]) => (
					<Place
						key={place}
						model={own}
						onNew={fresh.direct}
						place={place}
						row={undefined}
						sessions={there}
						slot={`${SLOT}:${place}`}
					/>
				))}
				{joined.length + elsewhere.size === 0 ? <div className={styles.note}>{t("noProjects")}</div> : null}
				<Older
					archive={archiveOf(rest)}
					fold={restFold}
					root={root}
					section="projects"
					settled={NO_ROWS}
					words="archivedCount"
				/>
				<More list={projects} />
			</Section>
			<Section
				action={
					here === undefined ? null : (
						<>
							<SectionMenu
								choices={[
									...others
										.filter(
											({ machine, status }) =>
												status !== "unavailable" && lists.get(machine)?.error === undefined,
										)
										.map(({ machine, name }) => ({
											id: machine,
											words: t("newChatOn", name),
											icon: <ComputerIcon />,
											run: () => elsewhereStart(machine),
										})),
									machinesChoice,
								]}
								section="chats"
								sessions={chats.flatMap((each) => (each.kind === "own" ? [sessionOf(each.row.row)] : []))}
								title={t("chats")}
							/>
							<IconButton
								aria-label={t("newChat")}
								className={styles.action}
								data-new-chat=""
								density="compact"
								hierarchy="tertiary"
								onClick={() => fresh.chat(here)}
							>
								<AddIcon />
							</IconButton>
						</>
					)
				}
				name="chats"
				title={t("chats")}
			>
				<Entries archive={archiveOf(away.get(CHATS))} entries={chats} level={0} model={own} root={root} />
				{chats.length === 0 ? <div className={styles.note}>{t("empty")}</div> : null}
				<More list={sessions} />
			</Section>
			<Unread machines={others} />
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
	archive,
}: {
	readonly archive: Archive;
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
			<Entries archive={archive} entries={entries} level={1} model={model} root={root} />
			{entries.length + archive.rows.length === 0 ? (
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
				action={group.length === 1 ? undefined : <NewIn group={group} onNew={onNew} root={root} />}
				model={model}
				onNew={onNew}
				place={row.row}
				row={row}
				sessions={ownRows}
				slot={`${SLOT}:${row.row}`}
				statuses={statuses}
			>
				<Documents model={model} place={row.row} />
				{list}
			</Place>
		);
	const [first] = group;
	// Cast: a member of another Pi names its machine.
	const machine = first!.machine as MachineId;
	const link = href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id: first!.id }));
	return (
		<RemoteFolder
			action={group.length === 1 ? undefined : <NewIn group={group} onNew={onNew} root={root} />}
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

/** A project's documents and whatever else in it has a page, above its sessions as in Pi's own tree, by Pi's switch. */
function Documents({ place, model }: { readonly place: WorkspaceId; readonly model: RailModel }) {
	return model.thingsShown === "none" ? null : <Shown model={model} place={place} />;
}

function Shown({ place, model }: { readonly place: WorkspaceId; readonly model: RailModel }) {
	const listed = model.source.useThings(place);
	const things = model.things(place, [...model.rootPath, place], listed, model.source.useGrouping());
	if (things.kind !== "ready") return null;
	return (
		<div style={depth(1)}>
			{things.content.map((row) => (
				<div data-machine-document={row.thing} key={row.thing}>
					<RailRowView model={model} row={row} />
				</div>
			))}
		</div>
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
	archive,
	level,
	model,
	root,
}: {
	readonly archive: Archive;
	readonly entries: readonly Entry[];
	readonly level: number;
	readonly model: RailModel;
	readonly root: WorkspaceId;
}) {
	const href = useModalRouteHref();
	const current = useCurrent();
	const fold = useState(false);
	const draw = (entry: Entry): ReactNode => {
		if (entry.kind === "own") return <Session key={entry.key} model={model} row={entry.row} />;
		const { machine, session } = entry;
		return (
			<RemoteRow
				current={current === session.id}
				href={href(RemotePlace, remoteRoute.format({ kind: "session", root, machine, id: session.id }))}
				key={entry.key}
				level={level}
				machine={machine}
				session={session}
			/>
		);
	};
	const isSettled = (entry: Entry, index: number) =>
		index >= SHOWN && (entry.kind === "own" ? markOf(entry.row) === "idle" : entry.session.status === undefined);
	const settled = entries.filter(isSettled);
	// One row is no longer than the line that would hide it.
	const folds = settled.length > 1 || archive.rows.length > 0;
	return (
		<div style={depth(level)}>
			{entries.map((entry, index) => {
				if (!folds || !isSettled(entry, index)) return draw(entry);
				// Once: open, it stands in the list below.
				if (fold[0]) return null;
				if (entry.kind === "own") return <OnScreen key={entry.key} model={model} row={entry.row} />;
				return current === entry.key ? draw(entry) : null;
			})}
			{folds ? (
				<Older
					archive={archive}
					fold={fold}
					root={root}
					section={level === 0 ? "chats" : "projects"}
					settled={settled.map((entry) => () => draw(entry))}
				/>
			) : null}
		</div>
	);
}

/** How many sessions of a list always show. */
const SHOWN = 6;

/** An older session's row, only while it is the one on screen: hundreds of others cost nothing. */
function OnScreen({ row, model }: { readonly row: SessionRow; readonly model: RailModel }) {
	const line = useMemo((): RailRow => railRowOf(row), [row]);
	return model.state.useSelected(line) ? <Session model={model} row={row} /> : null;
}

/** The machines whose Pi can't be read now: their sessions, as far as they are known, stay above. */
function Unread({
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
