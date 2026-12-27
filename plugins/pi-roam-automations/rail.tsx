// The sidebar's row: the way to the page, and how many automations need a look. Below it, while there are any, the
// reminders that are due.

import { CalendarMonthIcon, useLinks, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import styles from "./automations.module.css";
import { DueRow } from "./due.tsx";
import { messages } from "./messages.ts";
import { inOrder, needsLook, useMine, usePageTarget } from "./on-page.ts";
import { automationsPlugin } from "./plugin.ts";

/** Below Pinned (10) and the Secrets plugin's row (20), above the captains (30). */
export const AUTOMATIONS_SECTION: CodingRailSection = {
	slot: "body",
	part: automationsPlugin.id("section"),
	order: 22,
	component: Row,
};

function Row() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageTarget();
	const me = useMe();
	const mine = useMine();
	if (page === undefined || me?.kind !== "person") return null;
	const looks =
		mine.kind === "ready" ? inOrder(mine.value, t).filter(({ standing }) => needsLook(standing)).length : 0;
	return (
		<>
			<a className={styles.rail} data-automations="" href={links.href(page, { kind: "piece", piece: [] })}>
				<CalendarMonthIcon />
				<span className={styles.railName}>{t("title")}</span>
				{looks > 0 ? <span className={styles.railLooks}>{t("needYou", looks)}</span> : null}
			</a>
			<DueRow />
		</>
	);
}
