// The sessions and projects of the Pi running on another machine, listed under that machine's row in the sidebar.
// Read from this Pi's server (which reaches the machine over its connection). Each is a link to the panel showing it
// beside the sidebar (`remote-panel.tsx`), so it opens in the same window, as this Pi's own sessions do.

import { IconButton } from "@earendil-works/elanor-react";
import type { EpochMs, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	AddIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	navigate,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type CSSProperties, type ReactNode, useEffect } from "react";
import { Capped } from "./capped.tsx";
import { useKnown } from "./known.ts";
import { MachineLabel } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { allIn, within } from "./nesting.ts";
import { Open } from "./open.ts";
import { ProjectIcon } from "./project-icon.tsx";
import { ProjectMenu } from "./project-menu.tsx";
import type { RemoteProject, RemoteSession } from "./remote.ts";
import { useRemoteList } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { Hit, partsOf } from "./session-row.tsx";
import { StateSign } from "./state-sign.tsx";
import { TwoLines } from "./two-lines.tsx";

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
	const { nest } = useKnown();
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
		<RemoteRow
			current={current === each.id}
			href={link("session", each.id)}
			level={level}
			machine={machine}
			session={each}
		/>
	);
	const sessionsIn = (id: string) => data.sessions.filter((each) => each.parent === id);
	const byId = new Map(data.projects.map((project) => [project.id, project]));
	const tree = within(nest, [...byId.keys()]);
	const draw = (id: string, level: number): ReactNode => {
		const inside = sessionsIn(id);
		const subs = tree.get(id) ?? [];
		return (
			<Project
				current={current === id}
				href={link("project", id)}
				inside={allIn(tree, id).flatMap(sessionsIn)}
				key={id}
				level={level}
				project={byId.get(id)!}
				slot={`${slot}:remote:${id}`}
			>
				{subs.map((each) => draw(each, level + 1))}
				<Capped>
					{inside.map((each) => ({
						key: each.id,
						keep: each.status !== undefined,
						row: session(each, level + 1),
					}))}
				</Capped>
				{inside.length + subs.length === 0 ? (
					<div className={styles.note} style={depth(level + 1)}>
						{t("empty")}
					</div>
				) : null}
			</Project>
		);
	};
	const loose = data.sessions.filter((each) => !data.projects.some((project) => project.id === each.parent));
	return (
		<div data-remote-machine={machine}>
			<Capped>
				{loose.map((each) => ({ key: each.id, keep: each.status !== undefined, row: session(each, 0) }))}
			</Capped>
			{(tree.get("") ?? []).map((id) => draw(id, 0))}
			{local + data.sessions.length + data.projects.length === 0 && error === undefined ? (
				<div className={styles.note}>{t("empty")}</div>
			) : null}
			<ErrorLine text={error} />
		</div>
	);
}

/** Where its state sign stands; kept without one, so that every name starts in one column. */
function Lead({ status }: { readonly status: RemoteSession["status"] }) {
	return <span className={styles.remoteLead}>{status === undefined ? null : <StateSign status={status} />}</span>;
}

/** A session of another machine's Pi: its state sign, name, where it runs and its time; under it, that it works or failed. */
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
	const { t } = useMessages(messages);
	const { status } = session;
	return (
		<div className={styles.remoteSession} data-remote-session={session.id} data-current={current ? "" : undefined}>
			<div className={styles.remoteRow} style={depth(level)}>
				<Lead status={status} />
				<OpenLink current={current} href={href} name={session.name}>
					<MachineLabel machine={machine} />
					{session.touchedAt === undefined ? null : (
						<TimeAgo at={Number(session.touchedAt) as EpochMs} data-coding-session-time="" />
					)}
				</OpenLink>
			</div>
			{status === undefined ? null : (
				<div className={styles.detail} data-session-detail={status} style={depth(level)}>
					{/* The row's link ends above this line: a press here is a press on the row. */}
					<Hit says={partsOf} to={{ href, drag: NOTHING }} />
					<div className={styles.rest} data-rest="">
						<span className={styles.doing}>{t(`status_${status}`)}</span>
					</div>
					<MachineLabel machine={machine} />
				</div>
			)}
		</div>
	);
}

/** Another Pi's row has nothing of its own to drag but its address, which a link carries by itself. */
const NOTHING = { current: undefined };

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
	adds = true,
	folds = true,
	level = 0,
	children,
}: {
	/** `false`: it stands open, whatever its fold says. */
	readonly folds?: boolean;
	/** How far in it stands. */
	readonly level?: number;
	/** Whether a "+" at its row's end opens its start screen. */
	readonly adds?: boolean;
	readonly project: Pick<RemoteProject, "id" | "name" | "folder">;
	/** Its sessions and those of the projects inside it, whose state a dot says while it is folded. */
	readonly inside: readonly RemoteSession[];
	readonly slot: string;
	readonly current: boolean;
	readonly href: string;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [isOpen, setOpen] = usePageSlot(Open, slot);
	const open = isOpen || !folds;
	const status = (["failed", "working"] as const).find((each) => inside.some((session) => session.status === each));
	return (
		<div data-remote-project={project.id} style={depth(level)}>
			<TwoLines chats={inside.length} folder={project.folder} href={href} project={project.id}>
				<div
					className={folds ? `${styles.remoteRow} ${styles.remoteFolder}` : styles.remoteRow}
					style={depth(level)}
				>
					{folds ? (
						<IconButton
							aria-expanded={open}
							aria-label={open ? t("collapse", project.name) : t("expand", project.name)}
							className={styles.remoteFold}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setOpen(!open)}
						>
							<span className={styles.remoteFolderIcon}>
								<ProjectIcon project={project.id} />
							</span>
							<span className={styles.chevron}>
								<KeyboardArrowDownIcon />
							</span>
						</IconButton>
					) : (
						<span className={styles.remoteFolderIcon}>
							<ProjectIcon project={project.id} />
						</span>
					)}
					<OpenLink current={current} href={href} name={project.name} />
					{open || status === undefined ? null : (
						<span
							aria-label={t(status)}
							className={styles.dot}
							data-inside={status}
							role="img"
							title={t(status)}
						/>
					)}
					<ProjectMenu project={project} />
					{adds ? (
						<IconButton
							aria-label={t("newIn", project.name)}
							className={styles.remoteNew}
							density="compact"
							hierarchy="tertiary"
							onClick={() => navigate(href)}
						>
							<AddIcon />
						</IconButton>
					) : null}
				</div>
			</TwoLines>
			{open ? (
				<div className={styles.nest} data-level={level + 1} style={depth(level + 1)}>
					{children}
				</div>
			) : null}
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
