// A captain's crew under its row, one level in beside a thin line: the sessions going on, each with its state sign at its
// start, then a fold with the finished ones and those archived, which the captain does once their work is over. The
// finished session on screen shows while the fold is closed too.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import type { ArchivedRow, Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChatBubbleIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	useAction,
	useArchived,
	useLinks,
	useMessages,
	useMessageText,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { markOf, type RowStatus, reasonOf, TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, createContext, useContext, useMemo } from "react";
import styles from "./captains.module.css";
import { messages } from "./messages.ts";
import { type CaptainNow, crewByState, type SessionRow } from "./on-page.ts";
import type { Asked } from "./requests.ts";
import { StateSign } from "./state-sign.tsx";

/** Who waits for the person, for the rows of the crew. */
export const Asking = createContext<Asked>(new Map());

type Line = ComponentType<{ readonly row: RailRow }>;

/** The state sign at a crew session's start. */
export function CrewSign({ row }: { readonly row: RailRow }) {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	const presence = row.presence as RowStatus;
	return <StateSign reason={reasonOf(presence)} status={markOf(presence)} />;
}

const ends = new WeakMap<Line, Line>();

/** A crew session's row end: its flag while it waits for the person, then `Time`. One component for each `Time`. */
export function crewEnd(Time: Line): Line {
	let End = ends.get(Time);
	if (End === undefined) {
		End = ({ row }) => (
			<>
				<CrewFlag row={row} />
				<Time row={row} />
			</>
		);
		ends.set(Time, End);
	}
	return End;
}

/** Hidden where the Machines sidebar's row has a flag of its own before it (captains.module.css). */
function CrewFlag({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const asks = useContext(Asking);
	const asked = row.kind === "workspace" ? asks.get(row.workspace) : undefined;
	if (asked === undefined) return null;
	const words = asked[0]?.words;
	const said = typeof words === "object" ? text(words) : (words ?? t("waiting"));
	return (
		<span aria-label={said} className={styles.crewFlag} data-captain-flag="" role="img" title={said}>
			<ChatBubbleIcon />
		</span>
	);
}

type CrewProps = {
	readonly captain: CaptainNow;
	/** The captain's own row. */
	readonly line: RailRow;
	readonly model: RailModel;
	readonly asked: Asked;
	/** Whether the finished ones show, and to say so: its captain keeps it, also while its crew is away. */
	readonly done: boolean;
	readonly setDone: (open: boolean) => void;
};

export function Crew({ captain, line, model, asked, done: open, setDone: setOpen }: CrewProps) {
	const { t } = useMessages(messages);
	const list = useArchived(line.workspace, { screen: CodingApp });
	const { current, done } = crewByState(captain.crew, asked);
	const archived =
		list.kind === "ready"
			? list.rows.filter((row) => row.kind === SessionWorkspace.name && row.workspace !== captain.session)
			: [];
	const count = done.length + archived.length;
	const more = list.kind === "ready" && list.moreAfter;
	return (
		<div className={styles.crew}>
			{current.length + count === 0 && list.kind !== "loading" ? (
				<div className={styles.note}>{t("noCrew")}</div>
			) : null}
			<SideNavigation.List>
				{current.map((row) => (
					<CrewItem captain={line} key={row.workspace} model={model} row={row} />
				))}
			</SideNavigation.List>
			{count === 0 ? null : (
				<Button
					aria-expanded={open}
					className={styles.doneFold}
					data-captain-done=""
					hierarchy="tertiary"
					onClick={() => setOpen(!open)}
				>
					{t("done", more ? `${count}+` : String(count))}
					<KeyboardArrowDownIcon />
				</Button>
			)}
			<div className={styles.done} data-folded={open ? undefined : ""}>
				<SideNavigation.List>
					{done.map((row) => (
						<CrewItem captain={line} key={row.workspace} model={model} row={row} />
					))}
					{open
						? archived.map((row) => <ArchivedItem captain={line.workspace} key={row.workspace} row={row} />)
						: null}
				</SideNavigation.List>
				{open && more ? <More more={list.more} /> : null}
			</div>
			{list.kind === "failed" ? <ErrorLine text={list.error} /> : null}
		</div>
	);
}

/** The next page of a list. */
export function More({ more }: { readonly more: (ctx: Context) => Promise<null> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<Button hierarchy="tertiary" onClick={() => action.run(more)} pending={action.pending}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

/** A crew session as the sidebar's row view takes it, below the row of its captain. */
export const crewRow = (row: SessionRow, captain: RailRow): RailRow => ({
	kind: "workspace",
	workspace: row.workspace,
	workspaceKind: row.kind,
	name: row.name,
	path: [...captain.path, row.workspace],
	presence: row.presence,
	access: undefined,
});

function CrewItem({
	row,
	captain,
	model,
}: {
	readonly row: SessionRow;
	readonly captain: RailRow;
	readonly model: RailModel;
}) {
	const line = useMemo(() => crewRow(row, captain), [row, captain]);
	return (
		<SideNavigation.Item data-captain-crew={row.workspace}>
			<RailRowView model={model} row={line} />
		</SideNavigation.Item>
	);
}

const NO_READ = [] as const;

/** An archived session: Pi can't show one, so a press restores it and opens it, for a person who may. */
function ArchivedItem({ row, captain }: { readonly row: ArchivedRow; readonly captain: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useWorkspace(captain, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const move = held?.can.move;
	const action = useAction(held);
	return (
		<SideNavigation.Item data-captain-archived={row.workspace}>
			<Button
				aria-description={t("restores")}
				className={styles.archived}
				disabled={move === undefined}
				hierarchy="tertiary"
				onClick={() =>
					void action.run(async (ctx) => {
						await move?.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
						links.open({ kind: "workspace", workspace: row.workspace });
					})
				}
				pending={action.pending}
				title={t("restores")}
			>
				<span className={styles.archivedName}>{row.name}</span>
				<TimeAgo at={row.archivedAt} />
			</Button>
			<ErrorLine text={action.error} />
		</SideNavigation.Item>
	);
}
