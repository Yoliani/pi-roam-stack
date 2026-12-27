// The sidebar's Councils: each a row that opens it, and a new one.

import { IconButton } from "@earendil-works/elanor-react";
import { mayMake, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	ErrorLine,
	ForumIcon,
	useAction,
	useLinks,
	useMessages,
	useSelection,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { useId, useState } from "react";
import { CouncilKind } from "./contract.ts";
import styles from "./council.module.css";
import { messages } from "./messages.ts";
import { councilPlugin } from "./plugin.ts";
import { AllCouncils } from "./selections.ts";

const MAKES = ["makes"] as const;

/** Below the captains (30), above Places (50). */
export const COUNCILS_SECTION: CodingRailSection = {
	slot: "body",
	part: councilPlugin.id("section"),
	order: 40,
	component: Section,
};

/** Nothing for a reader who has no council and may make none. */
function Section({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const label = useId();
	const [isMaking, setMaking] = useState(false);
	const more = useAction();
	const councils = useSelection(AllCouncils, { workspace: root, screen: CodingApp });
	const place = useWorkspace(root, MAKES);
	const makes = place.kind === "ready" && mayMake(place.held.data.makes, CouncilKind);
	if (councils.kind === "loading" || councils.kind === "unavailable") return null;
	if (councils.kind === "failed") return <ErrorLine text={councils.error} />;
	if (councils.rows.length === 0 && !makes) return null;
	return (
		<nav aria-labelledby={label} data-councils="">
			<div className={styles.railHead}>
				<span className={styles.railLabel} id={label}>
					{t("councils")}
				</span>
				{makes ? (
					<IconButton
						aria-label={t("newCouncil")}
						data-council-new=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setMaking(true)}
					>
						<AddIcon />
					</IconButton>
				) : null}
			</div>
			{councils.rows.map(({ row, name, parent }) => (
				<a className={styles.rail} href={links.href({ kind: "thing", workspace: parent, thing: row })} key={row}>
					<ForumIcon />
					<span className={styles.railName}>{name}</span>
				</a>
			))}
			{councils.moreAfter ? (
				<button className={styles.railMore} onClick={() => void more.run(councils.more)} type="button">
					{t("more")}
				</button>
			) : null}
			{isMaking ? (
				<AddThing
					onAdded={() => setMaking(false)}
					onClose={() => setMaking(false)}
					opens
					start={{ kind: CouncilKind.name }}
					workspace={root}
				/>
			) : null}
		</nav>
	);
}
