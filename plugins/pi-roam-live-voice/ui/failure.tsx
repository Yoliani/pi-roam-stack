import { Button } from "@earendil-works/elanor-react";
import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useLinks, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { VoiceSettingsKind } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Failure } from "./call.tsx";
import styles from "./failure.module.css";

/** Why a call or dictation in `session` failed, with the way to the sign-in where that would mend it. */
export function FailureText({
	failure,
	session,
	onLeave,
}: {
	failure: Failure;
	session: SessionId;
	/** The settings open. */
	onLeave?: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.failure}>
			<div className={styles.reason}>
				<ErrorLine text={failure.reload ? t("outdatedPage") : failure.message} />
			</div>
			{failure.reload && (
				<Button density="compact" hierarchy="secondary" onClick={() => window.location.reload()}>
					{t("reload")}
				</Button>
			)}
			{failure.signIn && <Connect session={session} onLeave={onLeave} />}
		</div>
	);
}

/** Opens the settings in force in `session` where they live: only there can they be changed. */
function Connect({ session, onLeave }: { session: SessionId; onLeave: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const list = useThings(session, { kind: VoiceSettingsKind });
	const row =
		list.kind === "ready" ? list.rows.findLast((row) => row.available && row.letIn && !row.hidden) : undefined;
	const thing = row && idOf(VoiceSettingsKind, row);
	if (!row || !thing) return null;
	return (
		<Button
			density="compact"
			hierarchy="secondary"
			onClick={() => {
				links.open({ kind: "thing", workspace: row.from ?? session, thing }, { kind: "settings" });
				onLeave?.();
			}}
		>
			{t("connect")}
		</Button>
	);
}
