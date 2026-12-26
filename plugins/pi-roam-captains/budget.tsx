// What a goal's budget doesn't count or stop, said wherever a budget stands: work on models without a price in Pi, and
// the captain's own chat.

import { Notice, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import styles from "./captains.module.css";
import type { Goal } from "./contract.ts";
import { messages } from "./messages.ts";
import { type DefaultPrice, priceOf } from "./price.ts";

/** The price of the model the crew of `captain` works with by default; `undefined` while it loads. */
function useDefaultPrice(captain: WorkspaceId): DefaultPrice | undefined {
	const nearest = useNearestDefaults(captain);
	const models = useSessionModels(captain, "new");
	if (nearest.kind === "failed" || (nearest.kind === "ready" && nearest.defaults === undefined))
		return { kind: "unknown" };
	if (models.kind === "failed" || models.kind === "unavailable") return { kind: "unknown" };
	if (nearest.kind === "loading" || models.kind === "loading") return undefined;
	return priceOf(nearest.defaults!.model, models.rows);
}

function Warning({ children }: { readonly children: string }) {
	return (
		// What stands there as the page opens is no news to announce.
		<Notice.Root live={false} semantic="warning">
			<Notice.Icon />
			<Notice.Title>{children}</Notice.Title>
		</Notice.Root>
	);
}

/** What a budget won't stop, for a default model's `price`; `worked`: some of the crew's work had none already. */
export function BudgetNotice({
	price,
	worked,
}: {
	readonly price: DefaultPrice | undefined;
	readonly worked: boolean;
}) {
	const { t } = useMessages(messages);
	const lines = [
		...(price?.kind === "none" ? [t("budgetModelFree", price.model)] : []),
		...(price?.kind === "unknown" ? [t("budgetModelUnknown")] : []),
		...(worked ? [t("budgetWorkFree")] : []),
	];
	if (lines.length === 0) return null;
	return (
		<div className={styles.notices} data-budget-notice={price?.kind ?? ""}>
			{lines.map((line) => (
				<Warning key={line}>{line}</Warning>
			))}
		</div>
	);
}

/** What a person is to know of a budget before they agree to it. */
export function BudgetCaution({ captain, worked }: { readonly captain: WorkspaceId; readonly worked: boolean }) {
	const { t } = useMessages(messages);
	const price = useDefaultPrice(captain);
	return (
		<>
			<BudgetNotice price={price} worked={worked} />
			<Text className={styles.about}>{t("budgetCounts")}</Text>
		</>
	);
}

/** The budget of goal `goal` at work, on the captain's screen: what is spent, and what it doesn't stop. */
export function BudgetLine({ captain, goal }: { readonly captain: WorkspaceId; readonly goal: Goal }) {
	const { t } = useMessages(messages);
	const price = useDefaultPrice(captain);
	const { budget } = goal.terms;
	if (budget === null) return null;
	return (
		<div className={styles.notices} data-captain-budget="">
			<Text className={styles.about}>{t("goalBudget", goal.spent, budget)}</Text>
			{goal.unpriced ? (
				<Warning>{t("budgetGoalFree")}</Warning>
			) : price?.kind === "none" ? (
				<Warning>{t("budgetModelFree", price.model)}</Warning>
			) : null}
		</div>
	);
}
