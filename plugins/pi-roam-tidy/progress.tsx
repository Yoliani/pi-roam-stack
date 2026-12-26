// What an archive is doing and what came of it, with Undo for exactly those.

import { Button, Meter, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { Calls } from "./on-page.ts";
import type { Job } from "./own.ts";
import { Why } from "./pick-list.tsx";
import styles from "./tidy.module.css";

export function Progress({ job, calls }: { readonly job: Job; readonly calls: Calls | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [undone, setUndone] = useState<{ readonly restored: readonly SessionId[]; readonly refused: number }>();
	const undo = async () => {
		if (calls === undefined) return;
		const done = await action.run((ctx) => calls.restore({ kind: "batch", batch: job.batch }, ctx));
		if (done.kind === "done") setUndone(done.value);
	};
	if (!job.over)
		return (
			<div className={styles.progress} data-tidy-job="under-way">
				<Meter.Root max={job.total} value={job.looked}>
					<Meter.Label>{t("archiving", job.looked, job.total)}</Meter.Label>
					<Meter.Track>
						<Meter.Indicator />
					</Meter.Track>
				</Meter.Root>
				<Text className={styles.quiet}>{t("archivingNote")}</Text>
			</div>
		);
	return (
		<div className={styles.progress} data-tidy-job="over">
			<output className={styles.outcome}>
				<span className={styles.outcomeWords}>
					{undone === undefined
						? t("archived", job.archived)
						: [t("undone", undone.restored.length), undone.refused === 0 ? "" : t("refused", undone.refused)]
								.filter(Boolean)
								.join(" · ")}
				</span>
				{undone !== undefined || job.archived === 0 ? null : (
					<Button data-tidy-undo="" hierarchy="secondary" onClick={() => void undo()} pending={action.pending}>
						{t("undo")}
					</Button>
				)}
			</output>
			<ErrorLine text={action.error} />
			{job.left.length === 0 ? null : (
				<section>
					<h3 className={styles.groupTitle}>{t("left", job.left.length)}</h3>
					<ul className={styles.items}>
						{job.left.map(({ session, name, why, failed }) => (
							<li className={styles.item} data-tidy-left={session} key={session}>
								<span className={styles.words}>
									<span className={styles.name}>{name}</span>
									<span className={styles.facts}>
										{failed ? <span className={styles.why}>{t("leftFailed")}</span> : <Why why={why} />}
									</span>
								</span>
							</li>
						))}
					</ul>
				</section>
			)}
		</div>
	);
}
