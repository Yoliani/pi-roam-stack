// The end of a list of sessions: one quiet row, "12 older", that opens to those settled for longer and to the archived,
// of every machine. An archived one can't be shown, by Pi's rule: a press restores it and opens it, in the Pi it is of.

import { Button } from "@earendil-works/elanor-react";
import type { ArchivedRow, EpochMs, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	ArchiveIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	navigate,
	useAction,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MachineLabel } from "./machine-label.tsx";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import type { RemoteArchived } from "./remote.ts";
import { RemoteHost } from "./remote-host.tsx";
import { readAgain, useRemoteLists } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { SectionActions, type SectionName } from "./section-actions.ts";

/** An archived place or session: of this Pi, or a session of another machine's. */
export type Away =
	| { readonly kind: "own"; readonly key: string; readonly at: number; readonly row: ArchivedRow }
	| {
			readonly kind: "remote";
			readonly key: string;
			readonly at: number;
			readonly machine: MachineId;
			readonly session: RemoteArchived;
	  };

/** The older of this Pi's archive: more of it is read once a list is open. */
export type Archive = { readonly rows: readonly Away[]; readonly more: (() => void) | undefined };

/** How many rows show at once, and with each press on More. */
const PAGE = 50;

export function Older({
	settled,
	archive,
	root,
	fold: [open, setOpen],
	section,
	words = "older",
}: {
	readonly fold: readonly [boolean, (open: boolean) => void];
	readonly section: SectionName;
	/** The rows of the sessions settled for longer, the newest first. */
	readonly settled: readonly (() => ReactNode)[];
	readonly archive: Archive;
	readonly root: WorkspaceId;
	readonly words?: "older" | "archivedCount";
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const actions = (useRegistry(SectionActions) ?? []).filter(({ older }) => older === true);
	const [shown, setShown] = useState(PAGE);
	const { rows, more } = archive;
	const count = settled.length + rows.length;
	// Asked for while a list is open alone: a long archive costs nothing before.
	useEffect(() => {
		if (open) more?.();
	}, [open, more]);
	if (count === 0) return null;
	const all = [
		...settled,
		...rows.map(
			(each) => () =>
				each.kind === "own" ? (
					<Own key={each.key} row={each.row} />
				) : (
					<There away={each} key={each.key} root={root} />
				),
		),
	];
	return (
		<div data-older-list={count}>
			<Button
				aria-expanded={open}
				className={styles.olderFold}
				hierarchy="tertiary"
				onClick={() => {
					setOpen(!open);
					setShown(PAGE);
				}}
			>
				{t(words, `${count}${more === undefined ? "" : "+"}`)}
				<KeyboardArrowDownIcon />
			</Button>
			{open ? (
				<>
					{all.slice(0, shown).map((draw) => draw())}
					{all.length > shown ? (
						<Button className={styles.more} hierarchy="tertiary" onClick={() => setShown(shown + PAGE)}>
							{t("more")}
						</Button>
					) : null}
					{actions.map(({ id, title, run }) => (
						<Button
							className={styles.more}
							data-older-action={id}
							hierarchy="tertiary"
							key={id}
							onClick={() => run({ section, sessions: [] }, links)}
						>
							{text(title)}
						</Button>
					))}
				</>
			) : null}
		</div>
	);
}

/** An archived row's line: its name, that it is archived, and since when; a press restores it. */
function Line({
	id,
	name,
	at,
	onRestore,
	pending,
	children,
}: {
	readonly id: string;
	readonly name: string;
	readonly at: number;
	readonly onRestore: (() => void) | undefined;
	readonly pending: boolean;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<Button
			aria-description={t("restores")}
			className={styles.archived}
			data-archived={id}
			disabled={onRestore === undefined}
			hierarchy="tertiary"
			onClick={onRestore}
			pending={pending}
			title={t("restores")}
		>
			<span className={styles.archivedName}>
				<span>{name}</span>
				{children}
			</span>
			<ArchiveIcon />
			<TimeAgo at={at as EpochMs} className={styles.end} />
		</Button>
	);
}

const NO_READ = [] as const;

/** One of this Pi. It has no machine: Pi lets nobody read an archived session, and its list doesn't say. */
function Own({ row }: { readonly row: ArchivedRow }) {
	const links = useLinks();
	const place = useWorkspace(row.parent, NO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const move = held?.can.move;
	const action = useAction(held);
	const { workspace } = row;
	return (
		<>
			<Line
				at={row.archivedAt}
				id={workspace}
				name={row.name}
				onRestore={
					move === undefined
						? undefined
						: () =>
								void action.run(async (ctx) => {
									await move.archiveWorkspace({ workspace, archived: false }, ctx);
									links.open({ kind: "workspace", workspace });
								})
				}
				pending={action.pending}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

/** One of another machine's Pi: restored there, over the connection its panel uses. */
function There({ away, root }: { readonly away: Extract<Away, { kind: "remote" }>; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const { machine, session } = away;
	const answer = useRemoteLists().get(machine)?.answer;
	const [asked, setAsked] = useState(false);
	const server = answer?.server;
	const parent = session.parent ?? answer?.root;
	const reaches = server !== undefined && parent !== undefined;
	return (
		<>
			<Line
				at={away.at}
				id={session.id}
				name={session.name}
				onRestore={() => setAsked(true)}
				pending={asked && reaches}
			>
				<MachineLabel machine={machine} />
			</Line>
			{!asked ? null : reaches ? (
				<RemoteHost server={server}>
					<Restores
						onDone={() => {
							setAsked(false);
							// Listed first: the panel shows only what the list has.
							void readAgain(machine).then(() =>
								navigate(
									href(RemotePlace, remoteRoute.format({ kind: "session", root, machine, id: session.id })),
								),
							);
						}}
						parent={parent as WorkspaceId}
						session={session.id as WorkspaceId}
					/>
				</RemoteHost>
			) : (
				<ErrorLine text={t("notRestoredHere")} />
			)}
		</>
	);
}

/** Restores `session` into `parent` in the Pi around it, once; draws only why it can't. */
export function Restores({
	session,
	parent,
	onDone,
}: {
	readonly session: WorkspaceId;
	readonly parent: WorkspaceId;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const place = useWorkspace(parent, NO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const move = held?.can.move;
	const { run, error } = useAction(held);
	const begun = useRef(false);
	useEffect(() => {
		if (move === undefined || begun.current) return;
		begun.current = true;
		void run((ctx) => move.archiveWorkspace({ workspace: session, archived: false }, ctx)).then(({ kind }) => {
			if (kind === "done") onDone();
		});
	}, [move, run, session, onDone]);
	const refused = place.kind === "failed" ? place.error : place.kind === "ready" && move === undefined;
	return <ErrorLine text={error ?? (refused === true ? t("notRestoredHere") : refused || undefined)} />;
}
