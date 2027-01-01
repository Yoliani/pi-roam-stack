// The sidebar's state signs: Pi's own marks, so that what replaces them for everybody (a look) replaces them here too,
// and the flag of what waits for the person.

import { ChatBubbleIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionMark, type SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./captains.module.css";

/** While it works the transcript's mark, as Pi's own sidebar has it; else the sessions plugin's (idle: an empty place). */
export function StateSign({
	status,
	reason,
}: {
	readonly status: SessionStatus;
	readonly reason?: string | undefined;
}) {
	if (status !== "working") return <SessionMark reason={reason} status={status} />;
	return (
		<span className={styles.working} data-session-mark="working">
			<WorkingMark working />
		</span>
	);
}

/** What goes on in something folded, what matters most first: waits for the person, failed, works, answered. */
export function InsideSign({ state }: { readonly state: SessionStatus | "asks" }) {
	return state === "asks" ? <ChatBubbleIcon /> : <StateSign status={state} />;
}
