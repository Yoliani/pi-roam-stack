// A new project inside another: first the machine, each saying what it will be there, then Pi's own form with its folder.
// Where that machine's Pi has the project, it is made in it, a sub-project. Where it hasn't, there is nothing to make it in:
// it is a project of its own, shown inside for this person.

import { Button, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ModalRouteProps, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import { showInside } from "./inside-store.ts";
import { idsOf, useKnown } from "./known.ts";
import { messages } from "./messages.ts";
import { NewProjectHere, NewProjectThere } from "./new-project.tsx";
import { web } from "./open.ts";
import styles from "./project-sheet.module.css";
import { useRemoteLists } from "./remote-list.ts";

export const SubProject = web.modalRoute("sub-project");
export const openSubProject = (id: string) => openModalRoute(SubProject, [id]);

export function SubProjectSheet({ route, close }: ModalRouteProps<string>) {
	const { t } = useMessages(messages);
	const { root, here, machines, projects, nest } = useKnown();
	const lists = useRemoteLists();
	const [picked, setPicked] = useState<MachineId>();
	const group = projects.find(([first]) => first!.id === nest.keyOf.get(route.value));
	if (root === undefined || here === undefined || group === undefined)
		return (
			<SheetFrame onClose={close} title={t("newSubProject")}>
				<Text>{t("notFound")}</Text>
			</SheetFrame>
		);
	const { name } = group[0]!;
	const memberAt = (machine: string) => group.find((each) => each.machine === (machine === here ? null : machine));
	// With one machine there is nothing to choose, and the form stays should another come. None yet: they are being read.
	if (picked === undefined && machines.size === 1) setPicked(here);
	const at = picked;
	if (at !== undefined) {
		const inside = memberAt(at)?.id as WorkspaceId | undefined;
		const onMade =
			inside === undefined ? (project: string) => void showInside([project], idsOf(route.value)) : undefined;
		return at === here ? (
			<NewProjectHere inside={inside} onClose={close} onElsewhere={setPicked} onMade={onMade} root={root} />
		) : (
			<NewProjectThere inside={inside} machine={at} onClose={close} onMade={onMade} root={root} />
		);
	}
	const rows = [...machines].sort(([a], [b]) => Number(b === here) - Number(a === here));
	return (
		<SheetFrame onClose={close} title={t("newInside", name)}>
			<div className={styles.sheet}>
				<Text className={styles.quiet}>{t("whichMachine")}</Text>
				<ul className={styles.places}>
					{rows.map(([id, machine]) => {
						// Cast: the keys are the machines' ids.
						const each = id as MachineId;
						const why = machine.offline
							? t("offline")
							: each !== here && lists.get(each)?.answer?.server === undefined
								? t("notSignedIn")
								: undefined;
						return (
							<li className={styles.place} data-sub-project-at={machine.name} key={id}>
								<span className={styles.where}>
									<span>{machine.name}</span>
									<span className={styles.quiet}>
										{why ?? t(memberAt(id) === undefined ? "asShown" : "asReal", name)}
									</span>
								</span>
								<Button
									aria-label={`${t("chooseFolder")} ${machine.name}`}
									density="compact"
									disabled={why !== undefined}
									hierarchy="tertiary"
									onClick={() => setPicked(each)}
								>
									{t("chooseFolder")}
								</Button>
							</li>
						);
					})}
				</ul>
			</div>
		</SheetFrame>
	);
}
