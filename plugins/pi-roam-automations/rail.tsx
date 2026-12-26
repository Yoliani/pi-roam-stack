// The sidebar's automations: what asks for a look first, then what runs next, a few of them, and the way to the page.
// Folded, the line still says how many need a look.

import { IconButton, SideNavigation } from "@earendil-works/elanor-react";
import { bool, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	KeyboardArrowDownIcon,
	plugin,
	type Target,
	useLinks,
	useMe,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { useId } from "react";
import styles from "./automations.module.css";
import { messages } from "./messages.ts";
import { inOrder, type MineNow, needsLook, untilWords, useMine, useNow, usePageTarget } from "./on-page.ts";
import { automationsPlugin } from "./plugin.ts";

/** How many the sidebar shows, but for those that ask for a look: they all show. */
const FEW = 4;

const Folded = plugin(automationsPlugin.name).pageSlot<boolean>("rail-folded", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** Below the captains (30), above the places (50; the Machines sidebar's 40). */
export const AUTOMATIONS_SECTION: CodingRailSection = {
	slot: "body",
	part: automationsPlugin.id("section"),
	order: 35,
	component: Section,
};

function Section({ root }: { readonly root: WorkspaceId }) {
	const page = usePageTarget(root);
	const me = useMe();
	const mine = useMine();
	if (page === undefined || me?.kind !== "person" || mine.kind !== "ready") return null;
	return <Automations page={page} rows={mine.value} />;
}

function Automations({
	page,
	rows,
}: {
	readonly page: Target;
	readonly rows: Extract<MineNow, { kind: "ready" }>["value"];
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const label = useId();
	const now = useNow();
	const [folded, setFolded] = usePageSlot(Folded);
	const lines = inOrder(rows, t);
	const looks = lines.filter(({ standing }) => needsLook(standing)).length;
	const shown = folded ? [] : lines.slice(0, Math.max(FEW, looks));
	const at = (...piece: string[]) => links.href(page, { kind: "piece", piece });
	return (
		<SideNavigation.Root aria-labelledby={label} data-automations="">
			<div className={styles.railHead}>
				<a className={styles.railTitle} data-automations-open="" href={at()} id={label}>
					{t("title")}
				</a>
				{looks > 0 && folded ? <span className={styles.railLooks}>{t("needYou", looks)}</span> : null}
				{rows.length === 0 ? null : (
					<IconButton
						aria-expanded={!folded}
						aria-label={t(folded ? "show" : "hide")}
						className={styles.railFold}
						data-automations-fold=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setFolded(!folded)}
					>
						<KeyboardArrowDownIcon />
					</IconButton>
				)}
				<IconButton
					aria-label={t("add")}
					data-automations-add=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => links.open(page, { kind: "piece", piece: ["new"] })}
				>
					<AddIcon />
				</IconButton>
			</div>
			<SideNavigation.List>
				{shown.map(({ row, standing }) => (
					<SideNavigation.Item key={row.automation}>
						<SideNavigation.Link
							className={styles.railLink}
							data-automation-line={row.automation}
							data-standing={standing.kind}
							href={at(row.automation)}
						>
							<span className={styles.railRow}>
								<span className={styles.railName}>{row.name}</span>
								{standing.kind === "next" ? (
									<span className={styles.railWhen}>{untilWords(row.nextAt, now, t)}</span>
								) : (
									<span className={styles.railStanding} data-standing={standing.kind}>
										{standing.words}
									</span>
								)}
							</span>
						</SideNavigation.Link>
					</SideNavigation.Item>
				))}
				{!folded && lines.length > shown.length ? (
					<SideNavigation.Item>
						<SideNavigation.Link className={styles.railLink} href={at()}>
							<span className={styles.railWhen}>{t("all", lines.length)}</span>
						</SideNavigation.Link>
					</SideNavigation.Item>
				) : null}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}
