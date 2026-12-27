// The machines, apart from what runs on them: whether each can be reached, a new project there, its settings, and what
// other plugins add to a machine (`machine-actions.ts`). Opened from the menus of Projects and Chats.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	NotAvailable,
	SheetFrame,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useEffect, useRef, useState } from "react";
import { useKnown } from "./known.ts";
import { type MachineAction, MachineActions } from "./machine-actions.ts";
import { messages } from "./messages.ts";
import { NewProjectHere, NewProjectThere } from "./new-project.tsx";
import { web } from "./open.ts";
import styles from "./project-sheet.module.css";
import { AllSessions } from "./selections.ts";

export const MachinesRoute = web.modalRoute("machines");
export const openMachines = () => openModalRoute(MachinesRoute);

export function MachinesSheet({ close }: ModalRouteProps<undefined>) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const { root, here, machines } = useKnown();
	const actions = useRegistry(MachineActions) ?? [];
	const [making, setMaking] = useState<MachineId>();
	const [asked, setAsked] = useState<{ readonly machine: MachineId; readonly action: MachineAction }>();
	if (root === undefined)
		return (
			<SheetFrame onClose={close} title={t("machines")}>
				<NotAvailable />
			</SheetFrame>
		);
	if (making !== undefined)
		return making === here ? (
			<NewProjectHere onClose={close} onElsewhere={setMaking} root={root} />
		) : (
			<NewProjectThere machine={making} onClose={close} root={root} />
		);
	const rows = [...machines].sort(([a], [b]) => Number(b === here) - Number(a === here));
	return (
		<SheetFrame onClose={close} title={t("machines")}>
			<ul className={`${styles.places} ${styles.machines}`}>
				{rows.map(([id, { name, offline }]) => {
					// Cast: the keys are the machines' ids.
					const machine = id as MachineId;
					return (
						<li className={styles.place} data-machine-row={name} key={id}>
							<span className={styles.where}>
								<span>{name}</span>
								{offline ? <Text className={styles.quiet}>{t("offline")}</Text> : null}
							</span>
							<span className={styles.acts}>
								{offline ? null : (
									<Button density="compact" hierarchy="tertiary" onClick={() => setMaking(machine)}>
										{t("newProject")}
									</Button>
								)}
								<ButtonLink
									density="compact"
									hierarchy="tertiary"
									href={links.href({ kind: "thing", workspace: root, thing: machine })}
								>
									{t("settings")}
								</ButtonLink>
								{actions.map((action) => (
									<Button
										density="compact"
										hierarchy="tertiary"
										key={action.id}
										onClick={() => setAsked({ machine, action })}
										pending={asked?.machine === machine && asked.action === action}
									>
										{text(action.title)}
									</Button>
								))}
							</span>
						</li>
					);
				})}
			</ul>
			{asked === undefined ? null : (
				<Gather
					onDone={(sessions) => {
						setAsked(undefined);
						asked.action.run({ machine: asked.machine, sessions });
					}}
					machine={asked.machine}
					root={root}
				/>
			)}
		</SheetFrame>
	);
}

/** Finds this Pi's sessions on `machine`, asking each where it works: only now, as that is a read for each. */
function Gather({
	root,
	machine,
	onDone,
}: {
	readonly root: WorkspaceId;
	readonly machine: MachineId;
	readonly onDone: (sessions: readonly SessionId[]) => void;
}) {
	const list = useSelection(AllSessions, { workspace: root, screen: CodingApp });
	const rows = list.kind === "ready" ? list.rows : undefined;
	const [at, setAt] = useState<ReadonlyMap<WorkspaceId, string | null>>(new Map());
	const report = useCallback(
		(session: WorkspaceId, on: string | null) => setAt((was) => new Map(was).set(session, on)),
		[],
	);
	const told = useRef(false);
	useEffect(() => {
		if (rows === undefined || told.current || rows.some(({ row }) => !at.has(row))) return;
		told.current = true;
		onDone(rows.filter(({ row }) => at.get(row) === machine).map(({ row }) => sessionOf(row)));
	}, [rows, at, machine, onDone]);
	return rows?.map(({ row }) => <Where key={row} report={report} session={row} />);
}

function Where({
	session,
	report,
}: {
	readonly session: WorkspaceId;
	readonly report: (session: WorkspaceId, on: string | null) => void;
}) {
	const location = useConversationLocation(sessionOf(session), undefined);
	const on =
		location.kind === "loading" ? undefined : location.kind === "ready" ? (location.chosen?.machine ?? null) : null;
	useEffect(() => {
		if (on !== undefined) report(session, on);
	}, [session, on, report]);
	return null;
}
