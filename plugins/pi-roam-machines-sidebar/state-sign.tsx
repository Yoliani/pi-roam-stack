// A session's state sign: the ones the app's own rows draw, so that what replaces them for everybody does here too.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionMark, type SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./machines.module.css";
import { messages } from "./messages.ts";

/** While it works the transcript's mark, as in the app's sidebar; else the sessions plugin's (idle: an empty place). */
export function StateSign({
	status,
	reason,
}: {
	readonly status: SessionStatus;
	readonly reason?: string | undefined;
}) {
	const { t } = useMessages(messages);
	if (status !== "working") return <SessionMark reason={reason} status={status} />;
	return (
		<span aria-label={t("status_working")} className={styles.working} data-session-mark="working" role="img">
			<WorkingMark working />
		</span>
	);
}
