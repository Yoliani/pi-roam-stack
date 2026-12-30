// A captain's crew under its row: the sessions going on, then a fold with the finished ones and those archived, which
// the captain does once their work is over. The finished session on screen shows while the fold is closed too.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import type { ArchivedRow, Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArchiveIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	useAction,
	useArchived,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type CSSProperties, useMemo, useState } from "react";
import styles from "./captains.module.css";
import { messages } from "./messages.ts";
import { type CaptainNow, crewByState, type SessionRow } from "./on-page.ts";
import type { Asked } from "./requests.ts";

/** One level in: the coding app's rows indent by this property. */
const NESTED = { "--rail-depth": 1 } as CSSProperties;

type CrewProps = {
	readonly captain: CaptainNow;
	/** The captain's own row. */
	readonly line: RailRow;
	readonly model: RailModel;
	readonly asked: Asked;
};

export function Crew({ captain, line, model, asked }: CrewProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const list = useArchived(line.workspace, { screen: CodingApp });
	const { current, done } = crewByState(captain.crew, asked);
	const archived =
		list.kind === "ready"
			? list.rows.filter((row) => row.kind === SessionWorkspace.name && row.workspace !== captain.session)
			: [];
	const count = done.length + archived.length;
	const more = list.kind === "ready" && list.moreAfter;
	return (
		<div style={NESTED}>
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
					<ArchiveIcon />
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
