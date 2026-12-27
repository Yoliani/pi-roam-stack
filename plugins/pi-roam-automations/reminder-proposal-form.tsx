// The card of a reminder an agent proposes: its words, when, and one press that makes it the presser's.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type RequestFormProps,
	useAction,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./automations.module.css";
import { hidesIn } from "./hidden.ts";
import { messages } from "./messages.ts";
import { usePageTarget, whenWords } from "./on-page.ts";
import { MyReminders, type ReminderId } from "./reminder.ts";
import type { ReminderProposal } from "./reminder-proposal.ts";
import { Marked } from "./told.tsx";

type Props = RequestFormProps<Static<typeof ReminderProposal.input>, Static<typeof ReminderProposal.answer>>;

const NO_READ = [] as const;

/** So many characters a card's title shows whole, also on a phone. */
const TITLE = 40;

export function ReminderProposalForm(props: Props) {
	const { input, mine, canAnswer, refreshing, status, pending, answer, decline, request, failed } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageTarget();
	const hold = useHeld(MyReminders, {}, NO_READ);
	const calls = hold.kind === "ready" ? hold.held.plain : undefined;
	const making = useAction(calls);
	// Made, but the request isn't answered yet: it takes no reply while it is read again.
	const [made, setMade] = useState<ReminderId>();
	useEffect(() => {
		if (made === undefined || !canAnswer || refreshing || pending || failed) return;
		void answer({ reminder: made });
	}, [made, canAnswer, refreshing, pending, failed, answer]);
	const { draft, session } = input;
	// The card's title says it already, but for what it could cut or only write out.
	const whole = draft.text.length > TITLE || hidesIn(draft.text) > 0;
	if (mine !== undefined && mine !== null)
		return page === undefined ? null : (
			<ButtonLink
				className={styles.back}
				density="compact"
				hierarchy="tertiary"
				href={links.href(page, { kind: "piece", piece: [] })}
			>
				{t("reminderSet")}
			</ButtonLink>
		);
	return (
		<div className={styles.proposal} data-reminder-proposal="" inert={refreshing}>
			<div className={styles.title}>
				{whole ? (
					<span className={styles.task} data-reminder-text="">
						<Marked text={draft.text} />
					</span>
				) : null}
				<Text>{whenWords(draft.when, t)}</Text>
			</div>
			{status !== "open" ? null : !canAnswer && !refreshing ? (
				<Text>{t("cantApprove")}</Text>
			) : (
				<>
					<Text className={styles.quiet}>{t("reminderProposalNote")}</Text>
					<div className={styles.acts}>
						<Button
							data-reminder-approve=""
							disabled={calls === undefined || !canAnswer}
							hierarchy="primary"
							onClick={() =>
								calls &&
								void making.run(async (ctx) =>
									setMade((await calls.make({ draft, proposed: { request, session } }, ctx)).reminder),
								)
							}
							pending={making.pending || pending || made !== undefined}
						>
							{t("setReminder")}
						</Button>
						<Button
							disabled={!canAnswer || made !== undefined}
							hierarchy="tertiary"
							onClick={() => void decline()}
							pending={pending}
						>
							{t("decline")}
						</Button>
					</div>
					<ErrorLine text={hold.kind === "failed" ? hold.error : making.error} />
				</>
			)}
		</div>
	);
}
