// Under a new session's composer, while nothing is connected: the way to the first connection.
import { useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Mine } from "../contract.ts";
import { messages } from "../messages.ts";
import { CableIcon } from "./cable-icon.tsx";
import { usePlaces } from "./places.ts";
import { openMine } from "./settings.tsx";
import styles from "./styles.module.css";

/** Nothing in a session's own composer, where the conversation goes on. */
export function FirstConnection({ where }: ComposerButtonProps) {
	const me = useMe();
	return where.session === undefined && me?.kind === "person" ? <Unconnected /> : null;
}

/** Shown only once it is sure that neither the person nor a place of theirs has one. */
function Unconnected() {
	const { t } = useMessages(messages);
	const mine = useHeld(Mine, {}, ["connections"]);
	const places = usePlaces();
	if (mine.kind !== "ready" || mine.held.data.connections.length > 0) return null;
	if (!places || places.some(({ connections }) => connections.length > 0)) return null;
	return (
		<button className={styles.first} onClick={() => openMine()} type="button">
			<CableIcon />
			{t("connectFirst")}
		</button>
	);
}
