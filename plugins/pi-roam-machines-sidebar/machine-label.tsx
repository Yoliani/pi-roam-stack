// The quiet word at a session's row end: the machine it runs on, when that isn't this device, by its name in Pi's
// list. None for this device, where each machine has its own group, or where the machine isn't known. Offline, it says
// so with a sign.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLabelled } from "./known.ts";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";

export function MachineLabel({ machine }: { readonly machine: string | undefined }) {
	const { t } = useMessages(messages);
	const at = useLabelled()?.get(machine ?? "");
	if (at === undefined) return null;
	const words = at.offline ? t("offlineAt", at.name) : at.name;
	return (
		// Cut where the row has no room, it stays whole in the tooltip and for a screen reader.
		<span
			className={styles.onMachine}
			data-offline={at.offline ? "" : undefined}
			data-on-machine={at.name}
			title={words}
		>
			{at.offline ? <OfflineIcon /> : null}
			<span>{words}</span>
		</span>
	);
}

/** The label of one of this Pi's own sessions, by where its agent works. */
export function SessionMachine({ session }: { readonly session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	return <MachineLabel machine={location.kind === "ready" ? location.chosen?.machine : undefined} />;
}

/** A machine that can't be reached now: a ring crossed out, quiet as the word beside it. */
export function OfflineIcon() {
	return (
		<svg aria-hidden="true" fill="none" height="12" viewBox="0 0 20 20" width="12">
			<path
				d="M10 16a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM5.8 5.8l8.4 8.4"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.7"
			/>
		</svg>
	);
}
