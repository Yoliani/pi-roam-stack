// The captains a guest may write to, as somebody who sets it up picks them. Nothing of it shows without a Captains
// plugin here that says whose words direct a captain.

import { ErrorLine, RowList, RowNote, SwitchRow, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Choice } from "../contract.ts";
import { messages } from "../messages.ts";
import styles from "./guests.module.css";
import type { GuestSettingsProps } from "./settings.tsx";

type Held = GuestSettingsProps["held"];

export function Captains({
	held,
	data,
	configure,
}: {
	readonly held: Held;
	readonly data: Held["data"];
	readonly configure: NonNullable<Held["can"]["configure"]>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { overlap } = useAction(held);
	const { writes = false, picks = [], lifted = false } = data;
	const picked = picks.join();
	/** What the switches say; a list read before they changed doesn't fit them yet. */
	const asOf = `${writes} ${lifted} ${picked}`;
	const [read, setRead] = useState<{ readonly choices: readonly Choice[] | null; readonly asOf: string }>();
	const choices = read?.choices ?? null;
	// Again with every pick, and when one ended by itself; an answer that comes after a newer one is dropped.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asOf` says when the list is another
	useEffect(() => {
		let isLast = true;
		void overlap(async (ctx) => {
			const next = await configure.captains({}, ctx);
			if (isLast) setRead({ choices: next, asOf });
		});
		return () => {
			isLast = false;
		};
	}, [asOf]);
	if (choices === null) return null;
	const isNow = read?.asOf === asOf;
	/** What a captain is for, and what about it isn't as the switches above say. */
	const about = ({ name, about, picked, lifted: isLifted, harness }: Choice) =>
		[
			name === "" ? t("writesPickNote") : about,
			// One not picked yet starts lifted where the lock is.
			...(isNow && harness && !isLifted && (picked || !lifted) ? [t("lockHarness")] : []),
			...(isNow && lifted && picked && !isLifted ? [t("lockStays")] : []),
		]
			.filter((each) => each !== "")
			.join(" · ");
	return (
		<div data-guest-captains>
			<RowList>
				<SwitchRow
					checked={writes}
					description={t("mayWritesNote")}
					disabled={action.pending}
					label={t("mayWrites")}
					onChange={(on) => void action.run((ctx) => configure.setWrites({ on }, ctx))}
				/>
				{writes ? (
					<SwitchRow
						checked={!lifted}
						description={t("lockNote")}
						disabled={action.pending}
						label={t("lock")}
						onChange={(on) => void action.run((ctx) => configure.setLock({ on }, ctx))}
					/>
				) : null}
			</RowList>
			{writes && choices.length > 0 ? (
				<div className={styles.captains}>
					<RowList>
						{choices.map((choice) => (
							<SwitchRow
								checked={picks.includes(choice.captain)}
								description={about(choice)}
								disabled={action.pending}
								key={choice.captain}
								label={choice.name || t("writesOther")}
								onChange={(on) =>
									void action.run((ctx) => configure.pick({ captain: choice.captain, on }, ctx))
								}
							/>
						))}
					</RowList>
				</div>
			) : null}
			{writes && choices.length === 0 ? <RowNote>{t("writesNone")}</RowNote> : null}
			<RowNote data={{ "data-guest-writes-out": "" }}>{t("writesOut")}</RowNote>
			<RowNote data={{ "data-guest-lock": lifted ? "lifted" : "on" }}>
				{t(lifted ? "lockLifted" : "lockLimits")}
			</RowNote>
			<ErrorLine text={action.error} />
		</div>
	);
}
