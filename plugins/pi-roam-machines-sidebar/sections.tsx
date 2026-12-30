// The sidebar's Projects and Chats, from every machine. A project stands once, however many machines have it
// (`joining.ts`), and folds open to its sessions wherever they run; every session in no project is a chat. This Pi's own
// rows are the coding app's (`RailRowView`), with their menus and marks; those of another machine's Pi are links to the
// panel that shows them (`remote-panel.tsx`). Other Pis are read beside this: one that is slow or away holds nothing up.

import { type ArchivedRow, type SelectionRow, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	LanIcon,
	type PagedHold,
	useAction,
	useArchived,
	useMessages,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useLayoutEffect, useMemo, useState } from "react";
import { outside } from "./grouping.ts";
import { type Of, useJoined } from "./joined.ts";
import styles from "./machines.module.css";
import { depth, More, Place, railRowOf, Session, useMachineModel } from "./machines-section.tsx";
import { openMachines } from "./machines-sheet.tsx";
import { messages } from "./messages.ts";
import { allIn, within } from "./nesting.ts";
import { useThisDevice } from "./new-elsewhere.tsx";
import { type Archive, type Away, Older } from "./older.tsx";
import type { RemoteSession } from "./remote.ts";
import { Reads, useRemoteLists } from "./remote-list.ts";
import { RemotePlace, remoteRoute, useCurrent } from "./remote-route.ts";
import { Project as RemoteFolder, RemoteRow } from "./remote-section.tsx";
import { Section } from "./section-head.tsx";
import { SectionMenu } from "./section-menu.tsx";
import { AllCaptains, AllProjects, AllSessions, CAPTAINS_SECTION } from "./selections.ts";
import { Nothing, SnoozedGroup } from "./snooze-group.tsx";
import { PINNED, useListed } from "./snooze-store.ts";

type SessionRow = SelectionRow<WorkspaceId>;
type Props = {
	readonly root: WorkspaceId;
	readonly model: RailModel;
	readonly onShows: (shows: boolean) => void;
};
/** A session of this Pi (`own`) or of another machine's. */
type Entry = {
	readonly key: string;
	readonly touchedAt: number;
	/** Back from a snooze and not opened yet: first in its list, and never among the older. */
	readonly isBack: boolean;
} & (
	| { readonly kind: "own"; readonly row: SessionRow }
	| { readonly kind: "remote"; readonly machine: MachineId; readonly session: RemoteSession }
);

const SLOT = "projects";
const NO_ROWS: readonly never[] = [];
const NO_ARCHIVE: Archive = { rows: NO_ROWS, more: undefined };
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
	const own = useMachineModel(model, SLOT);
	// A project that shows only for what is on screen in it has no fold: there is nothing else to show.
	const unfolding = useMemo(
		(): RailModel => ({
			...own,
			look: (row) => {
				const look = own.look(row);
				return look.lead === "fold" ? { ...look, lead: "icon" } : look;
			},
		}),
		[own],
	);
	const restFold = useState(false);
	const archived = useArchived(root, { screen: CodingApp });
	const archivedRows = archived.kind === "ready" ? archived.rows : NO_ROWS;
	const moreArchived = useMoreArchived(archived);
	const machineRows = machines.kind === "ready" ? machines.rows : NO_ROWS;
	const others = here === undefined ? NO_ROWS : machineRows.filter(({ machine }) => machine !== here);
	const projectRows = projects.kind === "ready" ? projects.rows : NO_ROWS;
	// A captain's chat and crew show in the Captains section alone, while the sidebar has it.
	const captainsShown = model.sections.some((section) => section.part === CAPTAINS_SECTION);
	const captainRows = captainsShown && captains.kind === "ready" ? captains.rows : NO_ROWS;
	const allRows = sessions.kind === "ready" ? sessions.rows : NO_ROWS;
	const captainPlaces = useMemo(() => new Set(captainRows.map(({ row }) => row as string)), [captainRows]);
	const ordinary = useMemo(
		() => outside(allRows, captainPlaces).filter((row) => row.marks[PINNED] !== true),
		[allRows, captainPlaces],
	);
	const { rows, snoozed, snoozes } = useListed(root, ordinary, captainPlaces);
	const { answers, joined, nested } = useJoined({
		root,
		model,
		here,
		machines: machineRows,
		projects: projectRows,
		grouped: false,
	});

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
		for (const { row } of snoozed) seen.add(row);
		for (const row of rows) {
			seen.add(row.row);
			const isBack = snoozes.get(row.row)?.kind === "back";
			const entry: Entry = { kind: "own", key: row.row, touchedAt: row.touchedAt, isBack, row };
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
				const entry: Entry = { kind: "remote", key: session.id, touchedAt, isBack: false, machine, session };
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
		const newest = (a: Entry, b: Entry) => Number(b.isBack) - Number(a.isBack) || b.touchedAt - a.touchedAt;
		for (const list of [chats, ...inside.values()]) list.sort(newest);
		return { inside, chats, elsewhere, away, rest };
	}, [joined, rows, snoozed, snoozes, answers, root, archivedRows, captainRows]);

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
	const groups = new Map(joined.map((group) => [group[0]!.id, group]));
	const tree = within(nested, [...groups.keys()]);
	/** `only`: what is on screen, where nothing else shows; `null` without any of it. */
	const draw = (key: string, level: number, only?: ReadonlySet<string>): ReactNode => {
		const group = groups.get(key)!;
		const all = inside.get(key) ?? NO_ROWS;
		const entries = only === undefined ? all : all.filter((entry) => only.has(entry.key));
		const subs = (tree.get(key) ?? []).map((each) => draw(each, level + 1, only)).filter((each) => each !== null);
		if (only !== undefined && entries.length + subs.length === 0 && !group.some(({ id }) => only.has(id)))
			return null;
		return (
			<ProjectRow
				archive={archiveOf(away.get(key))}
				entries={entries}
				folds={only === undefined}
				group={group}
				key={key}
				level={level}
				model={only === undefined ? own : unfolding}
				root={root}
				row={byId.get(group.find(({ machine }) => machine === null)?.id ?? "")}
				subs={subs}
				within={allIn(tree, key).flatMap((each) => inside.get(each) ?? [])}
			/>
		);
	};
	const drawElsewhere = (only?: ReadonlySet<string>) =>
		[...elsewhere].map(([place, there]) => {
			const sessions = only === undefined ? there : there.filter(({ row }) => only.has(row));
			return sessions.length === 0 ? null : (
				<Place
					folds={only === undefined}
					key={place}
					model={only === undefined ? own : unfolding}
					place={place}
					row={undefined}
					sessions={sessions}
					slot={`${SLOT}:${place}`}
				/>
			);
		});
	const top = tree.get("") ?? [];
	const inProjects = [...inside.values()].flat();
	const andMore = (count: number, list: { readonly moreAfter: boolean }) => `${count}${list.moreAfter ? "+" : ""}`;
	return (
		<nav aria-label={t("projectsAndChats")} className={styles.sections} data-machines-ready="">
			{others.map(({ machine }) => (
				<Reads key={machine} machine={machine} root={root} />
			))}
			<Section
				action={
					<SectionMenu choices={[machinesChoice]} section="projects" sessions={NO_ROWS} title={t("projects")} />
				}
				count={andMore(joined.length + elsewhere.size, projects)}
				inSight={(shown) => (
					<>
						{top.map((key) => draw(key, 0, shown))}
						{drawElsewhere(shown)}
					</>
				)}
				model={own}
				name="projects"
				places={projectRows}
				sessions={[...ownOf(inProjects), ...[...elsewhere.values()].flat()]}
				statuses={statusesOf(inProjects)}
				title={t("projects")}
			>
				{top.map((key) => draw(key, 0))}
				{drawElsewhere()}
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
					<SectionMenu
						choices={[machinesChoice]}
						section="chats"
						sessions={ownOf(chats).map(({ row }) => sessionOf(row))}
						title={t("chats")}
					/>
				}
				count={andMore(chats.length, sessions)}
				inSight={(shown) => (
					<Entries
						archive={NO_ARCHIVE}
						entries={chats.filter(({ key }) => shown.has(key))}
						level={0}
						model={own}
						root={root}
					/>
				)}
				model={own}
				name="chats"
				places={NO_ROWS}
				sessions={ownOf(chats)}
				statuses={statusesOf(chats)}
				title={t("chats")}
			>
				<Entries archive={archiveOf(away.get(CHATS))} entries={chats} level={0} model={own} root={root} />
				{chats.length === 0 ? (
					<div className={styles.note}>
						<Nothing places={[root]}>{t("empty")}</Nothing>
					</div>
				) : null}
				<More list={sessions} />
			</Section>
			<SnoozedGroup model={own} root={root} rows={snoozed} />
			<Unread machines={others} />
		</nav>
	);
}

/** This Pi's sessions among `entries`. */
const ownOf = (entries: readonly Entry[]) => entries.flatMap((entry) => (entry.kind === "own" ? [entry.row] : []));
/** What goes on in the others. */
const statusesOf = (entries: readonly Entry[]) =>
	entries.flatMap((entry) => (entry.kind === "remote" ? [entry.session.status] : []));

/** One project, from every machine: this Pi's own row where it has it, else a folder of the other Pi's. */
function ProjectRow({
	group,
	row,
	entries,
	model,
	root,
	archive,
	level,
	folds,
	subs,
	within,
}: {
	readonly level: number;
	/** `false`: it stands open, with nothing but the `entries` and `subs` on screen. */
	readonly folds: boolean;
	/** The projects inside it: above its own sessions, by name, as folders stand above files. */
	readonly subs: readonly ReactNode[];
	/** Its sessions and all in those. */
	readonly within: readonly Entry[];
	readonly archive: Archive;
	readonly group: readonly Of[];
	readonly row: SessionRow | undefined;
	readonly entries: readonly Entry[];
	readonly model: RailModel;
	readonly root: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const current = useCurrent();
	const list = !folds ? (
		<Entries archive={NO_ARCHIVE} entries={entries} level={level + 1} model={model} root={root} />
	) : (
		<>
			<Entries archive={archive} entries={entries} level={level + 1} model={model} root={root} />
			{entries.length + archive.rows.length + subs.length === 0 ? (
				<div className={styles.note} style={depth(level + 1)}>
					<Nothing places={group.map(({ id }) => id)}>{t("empty")}</Nothing>
				</div>
			) : null}
		</>
	);
	if (row !== undefined)
		return (
			<Place
				folds={folds}
				model={model}
				place={row.row}
				row={row}
				level={level}
				sessions={ownOf(within)}
				slot={`${SLOT}:${row.row}`}
				statuses={statusesOf(within)}
				subs={subs}
			>
				{folds ? <Documents level={level + 1} model={model} place={row.row} /> : null}
				{list}
			</Place>
		);
	const [first] = group;
	// Cast: a member of another Pi names its machine.
	const machine = first!.machine as MachineId;
	const link = href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id: first!.id }));
	return (
		<RemoteFolder
			adds={false}
			folds={folds}
			current={current === first!.id}
			href={link}
			level={level}
			inside={within.flatMap((entry) => (entry.kind === "remote" ? [entry.session] : []))}
			project={first!}
			slot={`${SLOT}:${first!.id}`}
		>
			{subs}
			{list}
		</RemoteFolder>
	);
}

/** A project's documents and whatever else in it has a page, above its sessions as in Pi's own tree, by Pi's switch. */
type InPlace = { readonly place: WorkspaceId; readonly model: RailModel; readonly level: number };
function Documents(props: InPlace) {
	return props.model.thingsShown === "none" ? null : <Shown {...props} />;
}

function Shown({ place, model, level }: InPlace) {
	const listed = model.source.useThings(place);
	const things = model.things(place, [...model.rootPath, place], listed, model.source.useGrouping());
	if (things.kind !== "ready") return null;
	return (
		<div style={depth(level)}>
			{things.content.map((row) => (
				<div data-machine-document={row.thing} key={row.thing}>
					<RailRowView model={model} row={row} />
				</div>
			))}
		</div>
	);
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
		index >= SHOWN &&
		!entry.isBack &&
		(entry.kind === "own" ? markOf(entry.row) === "idle" : entry.session.status === undefined);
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
