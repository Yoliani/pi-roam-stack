// The sidebar's Councils: each a row that opens it, and a new one. The heading folds them away; folded, it says how many
// there are and whether one of them discusses or has a new answer, and no row is there.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { bool, mayMake, type SelectionRow, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	ErrorLine,
	ForumIcon,
	KeyboardArrowDownIcon,
	plugin,
	useAction,
	useLinks,
	useMessages,
	usePageSlot,
	useSelection,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useId, useMemo, useState } from "react";
import { CouncilKind } from "./contract.ts";
import styles from "./council.module.css";
import { messages } from "./messages.ts";
import { isNew } from "./news.ts";
import { councilPlugin } from "./plugin.ts";
import { AllCouncils } from "./selections.ts";

const MAKES = ["makes"] as const;

/** Whether Councils is open, kept per person and device. */
const Open = plugin("edgardo.council").pageSlot<boolean>("councils-open", {
	initial: true,
	stored: { version: 1, schema: bool() },
});

/** Above the captains (30), below the secrets (20). */
export const COUNCILS_SECTION: CodingRailSection = {
	slot: "body",
	part: councilPlugin.id("section"),
	order: 25,
	component: Section,
};

/** Nothing for a reader who has no council and may make none. */
function Section({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const label = useId();
	const [isOpen, setOpen] = usePageSlot(Open);
	const [isMaking, setMaking] = useState(false);
	const more = useAction();
	const councils = useSelection(AllCouncils, { workspace: root, screen: CodingApp });
	const place = useWorkspace(root, MAKES);
	const makes = place.kind === "ready" && mayMake(place.held.data.makes, CouncilKind);
	if (councils.kind === "loading" || councils.kind === "unavailable") return null;
	if (councils.kind === "failed") return <ErrorLine text={councils.error} />;
	if (councils.rows.length === 0 && !makes) return null;
	const count = `${councils.rows.length}${councils.moreAfter ? "+" : ""}`;
	return (
		<nav aria-labelledby={label} data-councils="">
			<div className={styles.railHead}>
				<h2 className={styles.railTitle}>
					<Button
						aria-expanded={isOpen}
						className={styles.railFold}
						data-council-fold=""
						hierarchy="tertiary"
						onClick={() => setOpen(!isOpen)}
					>
						<span id={label}>{t("councils")}</span>
						<KeyboardArrowDownIcon />
						{isOpen ? null : (
							<span className={styles.railInside}>
								{councils.rows.some(isWorking) ? (
									<Working />
								) : councils.rows.some(isNew) ? (
									<span className={styles.railSign} data-council-new-sign="">
										<SessionMark status="unread" />
									</span>
								) : null}
								<span className={styles.railCount}>{count}</span>
							</span>
						)}
					</Button>
				</h2>
				{makes ? (
					<IconButton
						aria-label={t("newCouncil")}
						className={styles.railNew}
						data-council-new=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setMaking(true)}
					>
						<AddIcon />
					</IconButton>
				) : null}
			</div>
			{isOpen ? (
				<>
					{councils.rows.map((each) => (
						<Row
							isNew={isNew(each)}
							isWorking={isWorking(each)}
							key={each.row}
							model={model}
							name={each.name}
							parent={each.parent}
							thing={each.row as ThingId}
						/>
					))}
					{councils.moreAfter ? (
						<button className={styles.railMore} onClick={() => void more.run(councils.more)} type="button">
							{t("more")}
						</button>
					) : null}
				</>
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

const isWorking = ({ attention }: Pick<SelectionRow, "attention">) => attention === "working";

/** A council's line. Its parts are plain values, so a change in one council draws that line alone. */
const Row = memo(function Row({
	thing,
	parent,
	name,
	isWorking,
	isNew,
	model,
}: {
	readonly thing: ThingId;
	readonly parent: WorkspaceId;
	readonly name: string;
	readonly isWorking: boolean;
	readonly isNew: boolean;
	readonly model: RailModel | undefined;
}) {
	const links = useLinks();
	const { t } = useMessages(messages);
	// Whether it is on screen, as the app's own rows learn it; only what names it is asked about.
	const line = useMemo(() => ({ kind: "thing", workspace: parent, thing }) as RailRow, [parent, thing]);
	const isHere = (model?.state.useSelected ?? useNever)(line);
	return (
		<a
			aria-current={isHere ? "page" : undefined}
			className={styles.rail}
			data-council-row={thing}
			href={links.href({ kind: "thing", workspace: parent, thing })}
		>
			<ForumIcon />
			<span className={styles.railName}>{name}</span>
			{isWorking ? <Working /> : isNew ? <span className={styles.railNews}>{t("newAnswer")}</span> : null}
		</a>
	);
});

/** Where the sidebar says nothing about what is on screen. */
const useNever = (_row: RailRow) => false;

/** The sign of a council at work: Pi's own, so what replaces it for everybody does here too. */
function Working() {
	const { t } = useMessages(messages);
	return (
		<span aria-label={t("discussing")} className={styles.railSign} data-council-working="" role="img">
			<WorkingMark working />
		</span>
	);
}
