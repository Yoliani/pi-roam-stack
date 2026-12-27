// The quiet label of a session that runs on another machine than this Pi's own.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ComputerIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useKnown } from "./known.ts";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";

export function MachineLabel({ machine }: { readonly machine: string | undefined }) {
	const { t } = useMessages(messages);
	const { here, machines, grouped } = useKnown();
	if (grouped || here === undefined || machine === undefined || machine === here) return null;
	const at = machines.get(machine);
	if (at === undefined) return null;
	return (
		<span className={styles.onMachine} data-on-machine={at.name} data-offline={at.offline ? "" : undefined}>
			<ComputerIcon />
			<span>{at.offline ? `${at.name} · ${t("offline")}` : at.name}</span>
		</span>
	);
}

/** The label of one of this Pi's own sessions, by where its agent works. */
export function SessionMachine({ session }: { readonly session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	return <MachineLabel machine={location.kind === "ready" ? location.chosen?.machine : undefined} />;
}
