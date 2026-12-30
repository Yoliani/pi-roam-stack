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
	const { writes = false, picks = [] } = data;
	const [choices, setChoices] = useState<readonly Choice[] | null>(null);
	const picked = picks.join();
	// Again with every pick, and when one ended by itself; an answer that comes after a newer one is dropped.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `picked` and `writes` say when the list is another
	useEffect(() => {
		let isLast = true;
		void overlap(async (ctx) => {
			const next = await configure.captains({}, ctx);
			if (isLast) setChoices(next);
		});
		return () => {
			isLast = false;
		};
	}, [picked, writes]);
	if (choices === null) return null;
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
			</RowList>
			{writes && choices.length > 0 ? (
				<div className={styles.captains}>
					<RowList>
						{choices.map(({ captain, name, about }) => (
							<SwitchRow
								checked={picks.includes(captain)}
								description={name === "" ? t("writesPickNote") : about}
								disabled={action.pending}
								key={captain}
								label={name || t("writesOther")}
								onChange={(on) => void action.run((ctx) => configure.pick({ captain, on }, ctx))}
							/>
						))}
					</RowList>
				</div>
			) : null}
			{writes && choices.length === 0 ? <RowNote>{t("writesNone")}</RowNote> : null}
			<RowNote data={{ "data-guest-writes-out": "" }}>{t("writesOut")}</RowNote>
			<RowNote>{t("writesCare")}</RowNote>
			<ErrorLine text={action.error} />
		</div>
	);
}
