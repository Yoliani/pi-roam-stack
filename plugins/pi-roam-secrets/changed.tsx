// What a form says when what it is about was changed or deleted elsewhere while somebody typed: nothing was saved, what
// they typed is still there, and how it is now.

import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./secrets.module.css";

export function ChangedMeanwhile({
	children,
	mayKeep = true,
	onKeep,
	onTake,
}: {
	/** How it is now. */
	readonly children: ReactNode;
	/** Whether all of it is there to be seen. */
	readonly mayKeep?: boolean;
	/** The person has seen it, and goes on with what they typed. */
	readonly onKeep: () => void;
	/** They take the newer one, and what they typed goes. */
	readonly onTake?: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={t("changedNow")} className={styles.generator} data-secrets-changed="">
			<strong role="alert">{t("changedTyped")}</strong>
			<h3 className={styles.label}>{t("changedNow")}</h3>
			{children}
			<div className={styles.ends}>
				{onTake === undefined ? null : (
					<Button data-secrets-take="" hierarchy="tertiary" onClick={onTake}>
						{t("changedTake")}
					</Button>
				)}
				<Button data-secrets-keep="" disabled={!mayKeep} hierarchy="secondary" onClick={onKeep}>
					{t("changedKeep")}
				</Button>
			</div>
		</section>
	);
}
