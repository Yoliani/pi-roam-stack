// Who gets a key or a login, in words: where agents may use it, on which other machines, and which plugins read it. A
// form or a card says it before it gives them something new.

import { Text } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { Scope } from "./own.ts";
import { usePlaceLabel, usePlaces } from "./places.tsx";
import styles from "./secrets.module.css";

/** The names of `machines`, each with its id if it can't be named. */
function useMachineNames(machines: readonly MachineId[]): string {
	const { t } = useMessages(messages);
	const names = useTargetNames({ things: machines });
	return machines.map((id) => names.things.get(id)?.name ?? `${t("anotherMachine")} (${id})`).join(", ");
}

export function UsedBy({
	of: { scope, machines, readers = [] },
}: {
	readonly of: {
		readonly scope: Scope;
		readonly machines: readonly MachineId[];
		readonly readers?: readonly string[];
	};
}) {
	const { t } = useMessages(messages);
	const label = usePlaceLabel(usePlaces().places);
	const on = useMachineNames(machines);
	return (
		<Text className={styles.muted} data-secrets-used="">
			{[
				scope.kind === "everywhere" ? t("usedEverywhere") : t("usedIn", scope.places.map(label).join(", ")),
				...(machines.length === 0 ? [] : [t("usedOn", on)]),
				...(readers.length === 0 ? [] : [t("usedBy", readers.join(", "))]),
			].join(" ")}
		</Text>
	);
}

/** What comes along when a key is allowed in one place more: its other machines, and the plugins that read it. */
export function ComesAlong({
	machines,
	readers,
}: {
	readonly machines: readonly MachineId[];
	readonly readers: readonly string[];
}) {
	const { t } = useMessages(messages);
	const on = useMachineNames(machines);
	if (machines.length === 0 && readers.length === 0) return null;
	return (
		<Text data-secrets-along="">
			{[
				...(machines.length === 0 ? [] : [t("alongOn", on)]),
				...(readers.length === 0 ? [] : [t("alongBy", readers.join(", "))]),
			].join(" ")}
		</Text>
	);
}
