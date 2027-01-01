// The sidebar's row: the way to the page, and how many automations need a look. Below it one line at most: the
// reminders that are due, or else an automation that failed or stopped.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, type Target, useLinks, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import styles from "./automations.module.css";
import { DueRow } from "./due.tsx";
import { messages } from "./messages.ts";
import { inOrder, needsLook, standingOf, useMine, usePageTarget } from "./on-page.ts";
import type { AutomationRow } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";

/** Below Pinned (10), above the Secrets plugin's row (20) and the captains (30). */
export const AUTOMATIONS_SECTION: CodingRailSection = {
	slot: "body",
	part: automationsPlugin.id("section"),
	order: 18,
	component: Row,
};

function Row() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageTarget();
	const me = useMe();
	const mine = useMine();
	if (page === undefined || me?.kind !== "person") return null;
	const looking = mine.kind === "ready" ? inOrder(mine.value, t).filter(({ standing }) => needsLook(standing)) : [];
	const looks = looking.length;
	// One that waits for an answer is counted, but has failed at nothing.
	const failed = looking.find(({ standing }) => standing.kind === "look")?.row;
	return (
		<>
			<a
				aria-label={looks > 0 ? t("railLooks", looks) : undefined}
				className={styles.rail}
				data-automations=""
				href={links.href(page, { kind: "piece", piece: [] })}
			>
				<CalendarMonthIcon />
				<span className={styles.railName}>{t("title")}</span>
				{looks > 0 ? <span className={styles.railCount}>{formatNumber(looks)}</span> : null}
			</a>
			<DueRow otherwise={failed === undefined ? null : <Failed page={page} row={failed} />} />
		</>
	);
}

/** The first automation that failed or stopped, and the way to its page. */
function Failed({ page, row }: { readonly page: Target; readonly row: AutomationRow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const words = t("railFailed", row.paused !== "", row.trouble !== "" && row.last?.state !== "failed");
	return (
		<a
			aria-label={`${row.name}: ${standingOf(row, t).words}`}
			className={`${styles.rail} ${styles.line}`}
			data-automation-failed=""
			href={links.href(page, { kind: "piece", piece: [row.automation] })}
		>
			<SessionMark status="failed" />
			<span className={styles.railName}>{row.name}</span>
			<span className={styles.railWhen}>{words}</span>
		</a>
	);
}
