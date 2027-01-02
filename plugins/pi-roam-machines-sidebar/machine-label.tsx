// The quiet word on a session's row: the machine it runs on, this device too, by its name in Pi's list, after a small
// computer, or offline after a sign that says so. None under a machine's own heading, and where the machine isn't known.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ComputerIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { createContext, useContext } from "react";
import { type Known, useMachineNames } from "./known.ts";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";

/** Set around the rows that stand under a machine's heading, which says the machine for them. */
export const UnderHeading = createContext(false);

type Machine = Known["machines"] extends ReadonlyMap<string, infer M> ? M : never;

/** The machine to name for a row that runs on `machine`; `undefined`: none. */
function useNamed(machine: string | undefined): Machine | undefined {
	const names = useMachineNames();
	return useContext(UnderHeading) ? undefined : names.get(machine ?? "");
}

export function MachineLabel({ machine }: { readonly machine: string | undefined }) {
	const at = useNamed(machine);
	return at === undefined ? null : <MachineWord at={at} />;
}

/** The machine a session's row names, by where its agent works; `undefined`: none. */
export function useSessionMachine(session: SessionId): Machine | undefined {
	const location = useConversationLocation(session, undefined);
	return useNamed(location.kind === "ready" ? location.chosen?.machine : undefined);
}

export function MachineWord({ at }: { readonly at: Machine }) {
	const { t } = useMessages(messages);
	const words = at.offline ? t("offlineAt", at.name) : at.name;
	// What says it is offline stands after the name, and gives way before it. A text that doesn't start with the name
	// stands whole.
	const [name, state] = words.startsWith(at.name) ? [at.name, words.slice(at.name.length)] : [words, ""];
	return (
		// Cut where the row has no room, it stays whole in the tooltip and for a screen reader.
		<span
			className={styles.onMachine}
			data-offline={at.offline ? "" : undefined}
			data-on-machine={at.name}
			title={words}
		>
			{at.offline ? <OfflineIcon /> : <ComputerIcon />}
			<span className={styles.machineWords}>
				<span className={styles.machineName}>{name}</span>
				{state === "" ? null : <span className={styles.machineState}>{state}</span>}
			</span>
		</span>
	);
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
