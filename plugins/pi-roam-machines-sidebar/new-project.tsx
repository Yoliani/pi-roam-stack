// A new project on a machine, by the app's own make form: in this Pi for this device, else in that machine's own Pi
// (`remote-host.tsx`), as its sessions are. A folder picked on another machine moves the form to that machine's Pi.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AddThing, ErrorLine, navigate, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";
import { OtherMachine } from "./new-elsewhere.tsx";
import { RemoteHost } from "./remote-host.tsx";
import { readAgain, useRemoteList } from "./remote-list.ts";
import { RemotePlace, remoteRoute } from "./remote-route.ts";

/** The add sheet's start: the project's make form. */
const MAKE_PROJECT = { kind: Project.name } as const;

export function NewProjectHere({
	root,
	onClose,
	onElsewhere,
}: {
	readonly root: WorkspaceId;
	readonly onClose: () => void;
	readonly onElsewhere: (machine: MachineId) => void;
}) {
	return (
		<OtherMachine value={onElsewhere}>
			<AddThing onAdded={onClose} onClose={onClose} opens start={MAKE_PROJECT} workspace={root} />
		</OtherMachine>
	);
}

export function NewProjectThere({
	root,
	machine,
	onClose,
}: {
	readonly root: WorkspaceId;
	readonly machine: MachineId;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { answer, error } = useRemoteList(root, machine);
	const href = useModalRouteHref();
	if (answer === undefined)
		return error === undefined ? <div className={styles.note}>{t("remoteReading")}</div> : <ErrorLine text={error} />;
	if (answer.server === undefined || answer.root === undefined) return <ErrorLine text={t("noServer")} />;
	return (
		<RemoteHost server={answer.server}>
			<AddThing
				onAdded={(added) => {
					onClose();
					if (added.kind !== "workspace") return;
					const id = added.workspace;
					// Listed first: the panel shows only what the list has.
					void readAgain(machine).then(() =>
						navigate(href(RemotePlace, remoteRoute.format({ kind: "project", root, machine, id }))),
					);
				}}
				onClose={onClose}
				start={MAKE_PROJECT}
				workspace={answer.root as WorkspaceId}
			/>
		</RemoteHost>
	);
}
