// The sidebar's Machines section: each machine folds open to its projects and sessions. Rows draw through the coding
// app's own `RailRowView`, so links, status marks and menus are the usual ones. Folds are kept per person and device,
// apart from the usual tree's.

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	bool,
	NO_TIME,
	type SelectionRow,
	sessionOf,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type LocationChoice, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ChatBubbleIcon,
	ComputerIcon,
	ErrorLine,
	FolderIcon,
	type Held,
	homePath,
	KeyboardArrowDownIcon,
	Menu,
	navigate,
	type PagedHold,
	slotOf,
	useAction,
	useHeld,
	useHost,
	useLinks,
	useMessages,
	useMessageText,
	useNames,
	usePageSlot,
	useRegistry,
	useSelection,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	LocationPage,
	type LocationPreset,
	markOf,
	type NearestDefaults,
	useConversationLocation,
	useNearestDefaults,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type CSSProperties,
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useAsking } from "./asked.tsx";
import { Capped } from "./capped.tsx";
import { groupByMachine, outside, type PlaceGroup } from "./grouping.ts";
import { SnoozeIcon } from "./icons.tsx";
import { KnowsJoined } from "./joined.ts";
import { useKnown } from "./known.ts";
import { MachineActions } from "./machine-actions.ts";
import { UnderHeading } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { allIn, within } from "./nesting.ts";
import { machineOf, useStartElsewhere, useThisDevice } from "./new-elsewhere.tsx";
import { NewProjectHere, NewProjectThere } from "./new-project.tsx";
import { Open, web } from "./open.ts";
import { AllPlaces, ByMachine } from "./preferences.ts";
import type { RemoteSession } from "./remote.ts";
import { RemoteMachineSessions } from "./remote-section.tsx";
import { Sections } from "./sections.tsx";
import { AllCaptains, AllProjects, AllSessions, CAPTAINS_SECTION } from "./selections.ts";
import { dragOf } from "./session-row.tsx";
import { Nothing, SnoozedGroup, SnoozeKeeper } from "./snooze-group.tsx";
import { PINNED, useListed, useSnoozes } from "./snooze-store.ts";
import { StateSign } from "./state-sign.tsx";
import { TwoLines } from "./two-lines.tsx";

type SectionProps = { readonly root: WorkspaceId; readonly model: RailModel };
/** `onShows`: whether the groups by machine show or are about to, `false` otherwise. One function for the page's life. */
type MachinesProps = SectionProps & {
	readonly onShows: (shows: boolean) => void;
	/** Whether Projects and Chats show, with the archived in them. */
	readonly onSections: (shows: boolean) => void;
};
type SessionRow = SelectionRow<WorkspaceId>;
type PlaceRow = RailRow & { readonly kind: "workspace" };
type Where = ReadonlyMap<WorkspaceId, MachineId | null>;
type RemoteStatus = NonNullable<RemoteSession["status"]>;
type Report = (workspace: WorkspaceId, machine: MachineId | null) => void;

/** Whether the usual tree shows below, where the person wants it (`AllPlaces`). */
const PlacesShown = web.pageSlot<boolean>("places", { initial: false, stored: { version: 1, schema: bool() } });

/** The section: Projects and Chats, or a group for each machine for who prefers that. */
export function MachinesSection(props: MachinesProps) {
	const [byMachine] = usePreference(ByMachine);
	const { onSections, onShows } = props;
	useLayoutEffect(() => onSections(!byMachine), [onSections, byMachine]);
	// Not while the choice is on its way: it reads as the default until then, and Activity would show for a moment.
	const known = useHeld(MyPreferences, { key: ByMachine.name }, NO_READ).kind !== "loading";
	useLayoutEffect(() => {
		if (known && !byMachine) onShows(false);
	}, [onShows, known, byMachine]);
	return (
		<>
			<SnoozeKeeper root={props.root} />
			{byMachine ? <ByMachineSection {...props} /> : <Sections {...props} />}
		</>
	);
}

/** One group for each machine: the machines, once their list and both lists of what runs on them are in. */
export function ByMachineSection({ root, model, onShows }: Omit<MachinesProps, "onSections">) {
	const { t } = useMessages(messages);
	const screen = { workspace: root, screen: CodingApp };
	const machines = useMachines(root);
	const sessions = useSelection(AllSessions, screen);
	const projects = useSelection(AllProjects, screen);
	// A captain's chat and crew show in the Captains section alone, while the sidebar has it.
	const captains = useSelection(AllCaptains, screen);
	const captainsShown = model.sections.some((section) => section.part === CAPTAINS_SECTION);
	const captainRows = captainsShown && captains.kind === "ready" ? captains.rows : undefined;
	const allRows = sessions.kind === "ready" ? sessions.rows : undefined;
	const captainPlaces = useMemo(
		() => new Set<string>((captainRows ?? []).map((captain) => captain.row)),
		[captainRows],
	);
	const ordinary = useMemo(() => outside(allRows ?? [], captainPlaces), [allRows, captainPlaces]);
	const { rows, snoozed } = useListed(root, ordinary, captainPlaces);
	const usual = useMachineModel(model, "snoozed");
	const devices = useThings(root, { kind: ThisDevice });
	const thisDevice = devices.kind === "ready" ? (devices.rows[0]?.thing ?? null) : null;
	const here = useThisDevice(root);
	const fresh = useNewSession(root);
	const elsewhere = useStartElsewhere(root);
	const [at, setAt] = useState<Where>(NOWHERE);
	const report = useCallback<Report>(
		(workspace, machine) =>
			setAt((was) => (was.get(workspace) === machine ? was : new Map(was).set(workspace, machine))),
		[],
	);
	const grouped = useMemo(() => {
		if (machines.kind !== "ready" || sessions.kind !== "ready" || projects.kind !== "ready") return undefined;
		return groupByMachine({
			root,
			// This device first, the others by name.
			machines: machines.rows
				.map((row) => row.machine)
				.sort((a, b) => Number(b === thisDevice) - Number(a === thisDevice)),
			sessions: rows,
			projects: projects.rows.map((row) => row.row),
			at,
		});
	}, [root, machines, sessions, rows, projects, at, thisDevice]);
	const shows = [machines, sessions, projects].every(({ kind }) => kind === "ready" || kind === "loading");
	useLayoutEffect(() => onShows(shows), [onShows, shows]);
	if (machines.kind === "failed") return <ErrorLine text={machines.error} />;
	if (sessions.kind === "failed") return <ErrorLine text={sessions.error} />;
	if (projects.kind === "failed") return <ErrorLine text={projects.error} />;
	if (machines.kind !== "ready" || sessions.kind !== "ready" || projects.kind !== "ready" || grouped === undefined)
		return null;
	// Not a flash of the captains' sessions while their list loads.
	if (captainsShown && captains.kind === "loading") return null;
	const projectRows = new Map(projects.rows.map((row) => [row.row, row]));
	return (
		<nav aria-label={t("machines")} className={styles.machines} data-machines-grouped="" data-machines-ready="">
			{rows.map(({ row }) => (
				<SessionWhere key={row} report={report} session={row} />
			))}
			<KnowsJoined here={here} machines={machines.rows} model={model} projects={projects.rows} root={root} />
			<ProjectsWhere projects={projects.rows} report={report} root={root} />
			{grouped.groups.map(({ machine, places, loose }) => {
				const row = machines.rows.find((each) => each.machine === machine);
				return (
					<Machine
						key={machine ?? "none"}
						machine={machine}
						loose={loose}
						model={model}
						name={row?.name ?? t("other")}
						offline={row?.status === "unavailable"}
						places={places}
						projectRows={projectRows}
						slot={`${root}:${machine ?? "none"}`}
						onNew={() => {
							if (machine === null) return;
							// A session is made in the Pi of the machine it works on.
							if (machine === thisDevice) fresh.machine(machine, row?.name ?? "");
							else elsewhere(machine);
						}}
						onNewProject={fresh.project}
						remote={machine !== null && machine !== thisDevice ? machine : null}
						root={root}
					/>
				);
			})}
			<SnoozedGroup model={usual} root={root} rows={snoozed} />
			{grouped.waiting > 0 ? <div className={styles.note}>{t("locating")}</div> : null}
			<More list={sessions} />
			<More list={projects} />
			<ErrorLine text={fresh.error} />
		</nav>
	);
}

/** The line above the usual tree, for who wants it: shows or hides it. The stylesheet hides the tree unless this says open. */
export function PlacesSwitch({ root }: SectionProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(PlacesShown, root);
	const [wanted] = usePreference(AllPlaces);
	if (!wanted) return <div data-machines-places="off" />;
	return (
		<div data-machines-places={open ? "open" : "folded"}>
			<FoldLine onToggle={setOpen} open={open} title={t("allPlaces")} />
		</div>
	);
}

/** Reports the machine a session works on; draws nothing. */
function SessionWhere({ session, report }: { readonly session: WorkspaceId; readonly report: Report }) {
	const location = useConversationLocation(sessionOf(session), undefined);
	const machine =
		location.kind === "loading" ? undefined : location.kind === "ready" ? (location.chosen?.machine ?? null) : null;
	useReport(session, machine, report);
	return null;
}

/** Reports the machine each project's new sessions start on; draws nothing. */
function ProjectsWhere({
	projects,
	root,
	report,
}: {
	readonly projects: readonly SessionRow[];
	readonly root: WorkspaceId;
	readonly report: Report;
}) {
	const devices = useThings(root, { kind: ThisDevice });
	if (devices.kind === "loading") return null;
	const device = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
	// Cast: a thing of the kind This device is a machine; the list types its ids as any thing's.
	const thisDevice = (device ?? null) as MachineId | null;
	return projects.map(({ row }) => <ProjectWhere key={row} project={row} report={report} thisDevice={thisDevice} />);
}

function ProjectWhere({
	project,
	thisDevice,
	report,
}: {
	readonly project: WorkspaceId;
	readonly thisDevice: MachineId | null;
	readonly report: Report;
}) {
	const nearest = useNearestDefaults(project);
	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	// No location chosen: new sessions get a scratch folder on This device.
	const chosen =
		location == null ? thisDevice : location.kind === "folder" ? location.location.machine : location.machine;
	useReport(project, nearest.kind === "loading" ? undefined : chosen, report);
	return null;
}

function useReport(workspace: WorkspaceId, machine: MachineId | null | undefined, report: Report): void {
	useLayoutEffect(() => {
		if (machine !== undefined) report(workspace, machine);
	}, [workspace, machine, report]);
}

/** One machine: its fold line, and while open its loose sessions, then its projects. */
function Machine({
	machine,
	name,
	offline,
	slot,
	places,
	loose,
	projectRows,
	model,
	onNew,
	onNewProject,
	remote,
	root,
}: {
	readonly remote: MachineId | null;
	readonly root: WorkspaceId;
	readonly onNew: () => void;
	readonly onNewProject: NewInProject;
	readonly machine: MachineId | null;
	readonly name: string;
	readonly offline: boolean;
	readonly slot: string;
	readonly places: readonly PlaceGroup<WorkspaceId, SessionRow>[];
	readonly loose: readonly SessionRow[];
	readonly projectRows: ReadonlyMap<WorkspaceId, SessionRow>;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(Open, slot);
	const own = useMachineModel(model, slot);
	const [remoteCount, setRemoteCount] = useState(0);
	// A new project's form, on another machine's Pi (`machine`) or this one (`null`).
	const [making, setMaking] = useState<{ readonly machine: MachineId | null }>();
	const sessionsHere = [...loose, ...places.flatMap((place) => place.sessions)];
	const count = sessionsHere.length + remoteCount;
	const { nest } = useKnown();
	const byId = new Map<string, PlaceGroup<WorkspaceId, SessionRow>>(places.map((each) => [each.place, each]));
	const tree = within(nest, [...byId.keys()]);
	const draw = (id: string, level: number): ReactNode => {
		const { place, sessions } = byId.get(id)!;
		return (
			<Place
				key={place}
				level={level}
				model={own}
				onNew={onNewProject}
				place={place}
				row={projectRows.get(place)}
				sessions={sessions}
				slot={`${slot}:${place}`}
				subs={(tree.get(id) ?? []).map((each) => draw(each, level + 1))}
				within={allIn(tree, id).flatMap((each) => byId.get(each)?.sessions ?? [])}
			/>
		);
	};
	return (
		<div className={styles.machine} data-machine={name} data-offline={offline ? "" : undefined}>
			<FoldLine
				action={
					machine === null ? null : (
						<NewMenu
							machine={machine}
							name={name}
							onProject={() => setMaking({ machine: remote })}
							onSession={onNew}
							sessions={sessionsHere}
						/>
					)
				}
				end={
					<>
						{open ? null : <Inside rows={sessionsHere} />}
						{offline ? t("offline") : count === 0 ? null : count}
					</>
				}
				icon={
					<>
						<ComputerIcon />
						{machine === null ? null : <span className={styles.status} />}
					</>
				}
				onToggle={setOpen}
				open={open}
				title={name}
			/>
			{making === undefined ? null : making.machine === null ? (
				<NewProjectHere
					onClose={() => setMaking(undefined)}
					onElsewhere={(other) => setMaking({ machine: other })}
					root={root}
				/>
			) : (
				<NewProjectThere machine={making.machine} onClose={() => setMaking(undefined)} root={root} />
			)}
			{open ? (
				<UnderHeading value>
					<div style={depth(0)}>
						{remote === null && places.length + loose.length === 0 ? (
							<div className={styles.note}>{t("empty")}</div>
						) : null}
						<Sessions model={own} rows={loose} />
						{remote === null ? null : (
							<RemoteMachineSessions
								local={places.length + loose.length}
								machine={remote}
								onCount={setRemoteCount}
								root={root}
								slot={slot}
							/>
						)}
						{(tree.get("") ?? []).map((id) => draw(id, 0))}
					</div>
				</UnderHeading>
			) : null}
		</div>
	);
}

/** A machine's "+": a new session or a new project there, and what other plugins add. */
function NewMenu({
	machine,
	name,
	sessions,
	onSession,
	onProject,
}: {
	readonly machine: MachineId;
	readonly name: string;
	readonly sessions: readonly SessionRow[];
	readonly onSession: () => void;
	readonly onProject: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const actions = useRegistry(MachineActions) ?? NO_ACTIONS;
	// A pick opens a window or a screen, which takes the focus: only a dismissal by key gives it back here.
	const picked = useRef(false);
	const pick = (open: () => void) => () => {
		picked.current = true;
		open();
	};
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("newAt", name)}
						className={styles.action}
						data-machine-new={name}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup
						finalFocus={(closeType) => {
							const back = !picked.current && (closeType === "keyboard" || closeType === "");
							picked.current = false;
							return back;
						}}
					>
						<Menu.Item closeOnClick icon={<ChatBubbleIcon />} onClick={pick(onSession)}>
							{t("newSession")}
						</Menu.Item>
						<Menu.Item closeOnClick icon={<FolderIcon />} onClick={pick(onProject)}>
							{t("newProject")}
						</Menu.Item>
						{actions.length === 0 ? null : <Menu.Separator />}
						{actions.map(({ id, title, icon: Icon, run }) => (
							<Menu.Item
								closeOnClick
								data-machine-action={id}
								icon={Icon === undefined ? undefined : <Icon />}
								key={id}
								onClick={pick(() => run({ machine, sessions: sessions.map(({ row }) => sessionOf(row)) }))}
							>
								{text(title)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

const NO_ACTIONS = [] as const;
const NO_SUBS: readonly ReactNode[] = [];

/** What a place no list gives a row for reads: its kind and name. */
const INFO = ["info"] as const;

/** What Make gives on a place's hold. */
type Make = NonNullable<Held<typeof Workspace, readonly []>["can"]["make"]>;

/** Starts a session in a project, by its name, its defaults and its Make. */
type NewInProject = (name: string, nearest: NearestDefaults, make: Make) => void;

/** A hold that reads nothing: only whether it is there, or what the reader may do with it. */
const NO_READ = [] as const;

const INERT = { kind: "inert" } as const;

/** A project (or another place holding sessions) under a machine, and while open its sessions there. */
export function Place({
	place,
	row,
	sessions,
	slot,
	model,
	onNew,
	statuses,
	level = 0,
	folds = true,
	within = sessions,
	subs = NO_SUBS,
	children,
}: {
	/** `false`: it stands open, whatever its fold says. */
	readonly folds?: boolean;
	/** How far in it stands. */
	readonly level?: number;
	/** The projects inside it, above its own sessions. */
	readonly subs?: readonly ReactNode[];
	/** What a "+" at its row's end does; left out: it has none. */
	readonly onNew?: NewInProject;
	/** What goes on in its sessions on other machines' Pis. */
	readonly statuses?: readonly (RemoteStatus | undefined)[];
	/** What it folds open to; left out: `sessions`. */
	readonly children?: ReactNode;
	readonly place: WorkspaceId;
	readonly row: SessionRow | undefined;
	readonly sessions: readonly SessionRow[];
	/** Those and all in the projects inside it, whose state a dot says while it is folded. */
	readonly within?: readonly SessionRow[];
	readonly slot: string;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const [open] = usePageSlot(Open, slot);
	const hold = useWorkspace(place, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const make = hold.kind === "ready" ? hold.held.can.make : undefined;
	const nearest = useNearestDefaults(place);
	const touchedAt = sessions[0]?.touchedAt ?? NO_TIME;
	const line = useMemo((): PlaceRow | undefined => {
		if (row !== undefined) return railRowOf(row);
		if (info === undefined) return undefined;
		return {
			kind: "workspace",
			workspace: place,
			workspaceKind: info.kind,
			name: names.place(info.kind, info.name),
			path: [place],
			presence: info.present ? { kind: "present", touchedAt, attention: "none", summary: null, marks: {} } : INERT,
			access: undefined,
		};
	}, [row, info, place, names, touchedAt]);
	// A place the reader only passes through has no fold: its sessions always show.
	const shown = open || !folds || line === undefined || line.presence.kind === "inert";
	const end = useMemo(
		(): PlaceEnd => ({ count: within.length + (statuses?.length ?? 0), folded: !shown, rows: within, statuses }),
		[within, shown, statuses],
	);
	const isPlace = line !== undefined && line.presence.kind !== "inert";
	const isProject = isPlace && line.workspaceKind === Project.name;
	const location = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	const app = line === undefined ? null : <RailRowView model={model} row={line} />;
	return (
		<div
			className={row === undefined ? undefined : onNew === undefined ? styles.project : styles.withAction}
			data-machine-place={place}
			style={depth(level)}
		>
			{line === undefined ? null : (
				<PlaceEnds.Provider value={end}>
					{isProject ? (
						<TwoLines
							chats={within.length + (statuses?.length ?? 0)}
							folder={location?.kind === "folder" ? location.location.folder : undefined}
							href={model.linkOf(line)}
							project={place}
							drag={dragOf(place, model.mentionOf(line), model.addressOf(model.linkOf(line)))}
						>
							{app}
						</TwoLines>
					) : (
						app
					)}
				</PlaceEnds.Provider>
			)}
			{shown || isPlace ? null : (
				<span className={styles.corner}>
					<Inside rows={within} statuses={statuses} />
				</span>
			)}
			{row === undefined || onNew === undefined ? null : (
				<IconButton
					aria-label={t("newIn", line?.name ?? row.name)}
					className={styles.action}
					density="compact"
					data-place-new={place}
					hierarchy="tertiary"
					disabled={make === undefined}
					onClick={() => make !== undefined && onNew(line?.name ?? row.name, nearest, make)}
				>
					<AddIcon />
				</IconButton>
			)}
			{!shown ? null : (
				<div className={styles.nest} data-level={level + 1} style={depth(level + 1)}>
					{subs}
					{children !== undefined ? (
						children
					) : (
						<>
							<div style={depth(level + 1)}>
								<Sessions model={model} rows={sessions} />
							</div>
							{sessions.length + subs.length === 0 ? (
								<div className={styles.note}>
									<Nothing places={[place]}>{t("empty")}</Nothing>
								</div>
							) : null}
						</>
					)}
				</div>
			)}
		</div>
	);
}

function Sessions({ rows, model }: { readonly rows: readonly SessionRow[]; readonly model: RailModel }) {
	const unpinned = rows.filter((row) => row.marks[PINNED] !== true);
	const snoozes = useSnoozes(rows);
	return (
		<Capped>
			{unpinned.map((row) => ({
				key: row.row,
				keep: markOf(row) !== "idle" || snoozes.get(row.row)?.kind === "back",
				row: <Session model={model} row={row} />,
			}))}
		</Capped>
	);
}

/** What goes on in a folded place: a session waiting for the person, else one failed, back, working or newly answered. */
export function Inside({
	rows,
	statuses = [],
}: {
	readonly rows: readonly SessionRow[];
	readonly statuses?: readonly (RemoteStatus | undefined)[] | undefined;
}) {
	const { t } = useMessages(messages);
	const marks = new Set<string | undefined>([...rows.map(markOf), ...statuses]);
	const asking = useAsking();
	if ([...useSnoozes(rows).values()].some(({ kind }) => kind === "back")) marks.add("back");
	const status = rows.some(({ row }) => asking.has(row))
		? "asks"
		: (["failed", "back", "working", "unread"] as const).find((each) => marks.has(each));
	if (status === undefined) return null;
	return (
		<span aria-label={t(status)} className={styles.inside} data-inside={status} role="img" title={t(status)}>
			{status === "asks" ? <ChatBubbleIcon /> : status === "back" ? <SnoozeIcon /> : <StateSign status={status} />}
		</span>
	);
}

export function Session({ row, model }: { readonly row: SessionRow; readonly model: RailModel }) {
	const line = useMemo(() => railRowOf(row), [row]);
	return (
		<div data-machine-session={row.row}>
			<RailRowView model={model} row={line} />
		</div>
	);
}

/** A list's row as the sidebar's row view takes it. */
export function railRowOf(row: SessionRow): PlaceRow {
	const { touchedAt, attention, summary, marks } = row;
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name: row.name,
		path: [row.parent, row.row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}

/** What a project's row end says, given by its own row: its sessions, folded or not. */
type PlaceEnd = {
	readonly count: number;
	readonly folded: boolean;
	readonly rows: readonly SessionRow[];
	readonly statuses?: readonly (RemoteStatus | undefined)[] | undefined;
};
const PlaceEnds = createContext<PlaceEnd | undefined>(undefined);

/** At a project's row end: folded, the sign of what matters most inside and how many it holds; then its fold sign. */
function ProjectEnd(_props: { readonly row: RailRow }) {
	const end = useContext(PlaceEnds);
	if (end === undefined) return null;
	return (
		<span className={styles.placeEnd}>
			{end.folded ? <Inside rows={end.rows} statuses={end.statuses} /> : null}
			{!end.folded || end.count === 0 ? null : <span className={styles.placeCount}>{end.count}</span>}
			<span aria-hidden className={styles.foldSign} data-folded={end.folded ? "" : undefined}>
				<KeyboardArrowDownIcon />
			</span>
		</span>
	);
}

/**
 * The sidebar's model for the rows under one machine: the usual one, but a project's fold is this machine's own (a
 * project may show under several), and a session has none (its things open in the usual tree).
 */
export function useMachineModel(model: RailModel, slot: string): RailModel {
	const host = useHost();
	return useMemo(
		() => ({
			...model,
			toggle: (place, open) => {
				slotOf(host, Open, `${slot}:${place}`).set(open);
			},
			state: { ...model.state, useOpening: openingUnder(slot) },
			look: (row) => {
				const look = model.look(row);
				const lead = look.lead === "disclosure" ? { ...look, lead: "none" as const } : look;
				// A project's row end: how many sessions it holds, the sign of what matters most inside while it folds, its fold sign.
				return row.kind === "workspace" && row.workspaceKind === Project.name
					? { ...lead, line: ProjectEnd }
					: lead;
			},
		}),
		[host, model, slot],
	);
}

/** How a project's row stands under one machine, as a hook of its row. */
function openingUnder(slot: string): RailModel["state"]["useOpening"] {
	return function useOpening(place) {
		const [open] = usePageSlot(Open, `${slot}:${place}`);
		return open ? "person" : "folded";
	};
}

/**
 * Starting a new session from a "+": a window picks where it works (the app's own location page, a machine and its
 * folders or a new scratch folder on it), then the session is made there and opens. With the commands plugin off, or
 * no default model to start it with, the app's start screen opens instead, with its Where at the place.
 */
function useNewSession(root: WorkspaceId) {
	const { t } = useMessages(messages);
	const openMenu = useOpenCommandMenu();
	const links = useLinks();
	const held = useWorkspace(root, NO_READ);
	const make = held.kind === "ready" ? held.held.can.make : undefined;
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	const nearest = useNearestDefaults(root);
	const model = nearest.kind === "ready" ? (nearest.defaults?.model ?? null) : null;
	const here = useThisDevice(root);
	const elsewhere = useStartElsewhere(root);
	const start = (choice: LocationChoice, make: Make | undefined) => {
		if (make === undefined) return;
		void action.run(async (ctx) => {
			const { workspace } = await make.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					name: t("sessionName"),
					input: { model, location: choice, nameFromFirstMessage: true },
				},
				ctx,
			);
			links.open({ kind: "workspace", workspace: sessionOf(workspace) });
		});
	};
	const pick = (make: Make | undefined, title: string, value: LocationChoice | null, preset?: LocationPreset) => {
		if (openMenu === undefined) {
			navigate(homePath(["~new", root], CodingApp));
			return;
		}
		openMenu({
			title,
			page: (
				<LocationPage workspace={root} value={value} preset={preset} onChange={(choice) => start(choice, make)} />
			),
		});
	};
	return {
		error: action.error,
		machine: (machine: MachineId, name: string) => pick(make, t("newOn", name), { kind: "scratch", machine }),
		project: ((name, defaults, make) => {
			const chosen = choiceOf(defaults);
			if (chosen !== null && here !== undefined && machineOf(chosen) !== here) {
				elsewhere(machineOf(chosen), chosen.kind === "folder" ? chosen.location.folder : undefined);
				return;
			}
			pick(
				make,
				t("newIn", name),
				chosen,
				chosen?.kind === "folder"
					? {
							title: messages.message("projectFolder", name),
							value: chosen,
							onPick: () => start(chosen, make),
						}
					: undefined,
			);
		}) satisfies NewInProject,
	};
}

/** A place's default location as a choice (`null`: a scratch folder on This device). */
function choiceOf(defaults: NearestDefaults): LocationChoice | null {
	const location = defaults.kind === "ready" ? defaults.defaults?.location : undefined;
	if (location == null) return null;
	return location.kind === "folder"
		? { kind: "folder", location: location.location }
		: { kind: "scratch", machine: location.machine };
}

/** Loads a list's next page, while it has one. */
export function More({ list }: { readonly list: Extract<PagedHold<SessionRow>, { readonly kind: "ready" }> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	if (!list.moreAfter) return null;
	return (
		<>
			<Button hierarchy="tertiary" onClick={() => action.run(list.more)} pending={action.pending}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** A group's head, which folds what is below it: a machine, or all places. */
export function FoldLine({
	title,
	icon,
	end,
	open,
	onToggle,
	action,
	head,
}: {
	readonly title: string;
	readonly icon?: ReactNode;
	readonly end?: ReactNode;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly action?: ReactNode;
	/** A heading of its own (Snoozed), as a section's is: not a quiet group's label. */
	readonly head?: boolean;
}) {
	return (
		<div className={styles.foldRow} data-kind={head === true ? "head" : undefined}>
			<Button aria-expanded={open} className={styles.fold} hierarchy="tertiary" onClick={() => onToggle(!open)}>
				{icon === undefined ? null : <span className={styles.icon}>{icon}</span>}
				<span className={styles.name}>{title}</span>
				<span aria-hidden className={styles.chevron}>
					<KeyboardArrowDownIcon />
				</span>
				<span className={styles.lineEnd}>{end}</span>
			</Button>
			{action}
		</div>
	);
}

/** The rows inside stand `level` steps in: the coding app's rows indent by this property. */
export function depth(level: number): CSSProperties {
	// A custom property: CSSProperties has no field for it.
	return { "--rail-depth": level } as CSSProperties;
}

const NOWHERE: Where = new Map();
