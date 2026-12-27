// The sessions and projects of the Pi running on another machine, listed under that machine's row in the sidebar.
// Read from this Pi's server (which reaches the machine over its connection). Each is a link to the panel showing it
// beside the sidebar (`remote-panel.tsx`), so it opens in the same window, as this Pi's own sessions do.

import { IconButton } from "@earendil-works/elanor-react";
import type { EpochMs, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	AddIcon,
	ErrorLine,
	FolderIcon,
	FolderOpenIcon,
	KeyboardArrowDownIcon,
	MoreHorizIcon,
	navigate,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { SessionMark, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type CSSProperties, type ReactNode, useEffect } from "react";
import { Capped } from "./capped.tsx";
import { MachineLabel } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { Open } from "./open.ts";
import type { RemoteProject, RemoteSession } from "./remote.ts";
import { useRemoteList } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { Status } from "./session-row.tsx";

/** The other Pi's sessions and projects under one machine; `slot` keeps its projects' folds. */
export function RemoteMachineSessions({
	root,
	machine,
	slot,
	local,
	onCount,
}: {
	readonly root: WorkspaceId;
	readonly machine: MachineId;
	readonly slot: string;
	/** How many of this Pi's own places and sessions show under the machine. */
	readonly local: number;
	readonly onCount: (count: number) => void;
}) {
	const { t } = useMessages(messages);
	const { answer, error } = useRemoteList(root, machine);
	const href = useModalRouteHref();
	const shown = useModalRouteView();
	const current = shown.kind === "modal-route" && shown.modalRoute.id === RemotePlace ? shown.piece.at(-1) : undefined;
	useEffect(() => {
		onCount(answer?.sessions.length ?? 0);
	}, [answer, onCount]);
	if (answer === undefined) return error === undefined ? <Reading /> : <ErrorLine text={error} />;
	const data = answer;
	const link = (kind: "session" | "project", id: string) =>
		href(RemotePlace, remoteRoute.format({ kind, root, machine, id }));
	const session = (each: RemoteSession, level: number) => (
		<div className={styles.remoteRow} data-remote-session={each.id} style={depth(level)}>
			<OpenLink current={current === each.id} href={link("session", each.id)} name={each.name}>
				{each.status !== undefined ? (
					<SessionMark status={each.status} />
				) : each.touchedAt === undefined ? null : (
					<TimeAgo at={Number(each.touchedAt) as EpochMs} />
				)}
			</OpenLink>
		</div>
	);
	const loose = data.sessions.filter((each) => !data.projects.some((project) => project.id === each.parent));
	return (
		<div data-remote-machine={machine}>
			<Capped>
				{loose.map((each) => ({ key: each.id, keep: each.status !== undefined, row: session(each, 0) }))}
			</Capped>
			{data.projects.map((project) => {
				const inside = data.sessions.filter((each) => each.parent === project.id);
				return (
					<Project
						current={current === project.id}
						href={link("project", project.id)}
						inside={inside}
						key={project.id}
						project={project}
						slot={`${slot}:remote:${project.id}`}
					>
						<Capped>
							{inside.map((each) => ({ key: each.id, keep: each.status !== undefined, row: session(each, 1) }))}
						</Capped>
						{inside.length === 0 ? (
							<div className={styles.note} style={depth(1)}>
								{t("empty")}
							</div>
						) : null}
					</Project>
				);
			})}
			{local + data.sessions.length + data.projects.length === 0 && error === undefined ? (
				<div className={styles.note}>{t("empty")}</div>
			) : null}
			<ErrorLine text={error} />
		</div>
	);
}

/** A session of another machine's Pi among this one's: its name and time, and under it what goes on and where. */
export function RemoteRow({
	session,
	machine,
	href,
	current,
	level,
}: {
	readonly session: RemoteSession;
	readonly machine: MachineId;
	readonly href: string;
	readonly current: boolean;
	readonly level: number;
}) {
	return (
		<div className={styles.remoteSession} data-remote-session={session.id} data-current={current ? "" : undefined}>
			<div className={styles.remoteRow} style={depth(level)}>
				<OpenLink current={current} href={href} name={session.name}>
					{session.touchedAt === undefined ? null : <TimeAgo at={Number(session.touchedAt) as EpochMs} />}
				</OpenLink>
			</div>
			<div className={styles.detail}>
				{session.status === undefined ? null : <Status of={session.status} />}
				<MachineLabel machine={machine} />
			</div>
		</div>
	);
}

/** The place of the rows while the other Pi is asked for them. */
function Reading() {
	const { t } = useMessages(messages);
	return (
		<output aria-label={t("remoteReading")} className={styles.reading}>
			<span />
			<span />
			<span />
		</output>
	);
}

/** A project of the other Pi: a folder whose icon folds it and whose name opens it, and while open `children`. */
export function Project({
	project,
	inside,
	slot,
	current,
	href,
	onPlaces,
	action,
	children,
}: {
	/** What stands at its row's end; left out: a "+" that opens its start screen. */
	readonly action?: ReactNode;
	/** Says where it lives. */
	readonly onPlaces?: () => void;
	readonly project: Pick<RemoteProject, "id" | "name">;
	/** Its sessions, whose state a dot says while it is folded. */
	readonly inside: readonly RemoteSession[];
	readonly slot: string;
	readonly current: boolean;
	readonly href: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(Open, slot);
	const status = (["failed", "working"] as const).find((each) => inside.some((session) => session.status === each));
	return (
		<div data-remote-project={project.id}>
			<div className={`${styles.remoteRow} ${styles.remoteFolder}`} style={depth(0)}>
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse", project.name) : t("expand", project.name)}
					className={styles.remoteFold}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setOpen(!open)}
				>
					<span className={styles.remoteFolderIcon}>{open ? <FolderOpenIcon /> : <FolderIcon />}</span>
					<span className={styles.chevron}>
						<KeyboardArrowDownIcon />
					</span>
				</IconButton>
				<OpenLink current={current} href={href} name={project.name}>
					{open || status === undefined ? null : (
						<span aria-label={t(status)} className={styles.inside} data-inside={status} role="img" />
					)}
				</OpenLink>
				{onPlaces === undefined ? null : (
					<IconButton
						aria-label={`${t("projectPlaces")} ${project.name}`}
						className={styles.remoteNew}
						data-project-places={project.id}
						density="compact"
						hierarchy="tertiary"
						onClick={onPlaces}
					>
						<MoreHorizIcon />
					</IconButton>
				)}
				{action ?? (
					<IconButton
						aria-label={t("newIn", project.name)}
						className={styles.remoteNew}
						density="compact"
						hierarchy="tertiary"
						onClick={() => navigate(href)}
					>
						<AddIcon />
					</IconButton>
				)}
			</div>
			{open ? children : null}
		</div>
	);
}

/** A row's name, a link to its panel; the whole row is its target. */
function OpenLink({
	name,
	current,
	href,
	children,
}: {
	readonly name: string;
	readonly current: boolean;
	readonly href: string;
	readonly children?: ReactNode;
}) {
	return (
		<a aria-current={current ? "page" : undefined} className={styles.remoteOpen} href={href}>
			<span className={styles.name}>{name}</span>
			<span className={styles.end}>{children}</span>
		</a>
	);
}

/** Rows inside stand `level` steps in: the coding app's rows indent by this property. */
function depth(level: number): CSSProperties {
	// A custom property: CSSProperties has no field for it.
	return { "--rail-depth": level } as CSSProperties;
}
