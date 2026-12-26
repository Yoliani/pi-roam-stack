// The card of the sessions an agent would like archived, in the chat and the Inbox: the same list as by hand, ticked
// where nothing speaks against it, and one press that archives those as the person who presses. The archive's id is the
// request's, so a press cut off, or a page loaded anew, archives nothing twice.

import { Button, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { Loading } from "./archive-sheet.tsx";
import { messages } from "./messages.ts";
import { useCalls, useJob, useRead } from "./on-page.ts";
import type { Row } from "./own.ts";
import { PickList, usePicks } from "./pick-list.tsx";
import { Progress } from "./progress.tsx";
import type { Proposal } from "./proposal.ts";
import styles from "./tidy.module.css";

type Props = RequestFormProps<Static<typeof Proposal.input>, Static<typeof Proposal.answer>>;
const NO_ROWS: readonly Row[] = [];

export function ProposalForm(props: Props) {
	const { input, mine, canAnswer, refreshing, status, pending, failed, answer, decline, request } = props;
	const { t } = useMessages(messages);
	const { calls, error } = useCalls();
	const job = useJob();
	const { sessions } = input;
	const isOpen = status === "open";
	const read = useRead(
		`proposal:${request}`,
		(own, ctx) => own.look({ scope: { kind: "sessions", sessions } }, ctx),
		true,
	);
	const rows = read.kind === "ready" ? read.value.rows : NO_ROWS;
	const picks = usePicks(rows);
	const action = useAction();
	const own = job?.batch === request ? job : undefined;
	const [started, setStarted] = useState(false);
	const archived = own?.over === true ? own.archived : undefined;
	const asked = sessions.length;
	// Said once: the request takes a moment to show it, and none at all while it is read again.
	const said = useRef(false);
	useEffect(() => {
		if (archived === undefined || said.current || !isOpen || !canAnswer || refreshing || pending) return;
		said.current = true;
		void answer({ archived, left: asked - archived });
	}, [archived, isOpen, canAnswer, refreshing, pending, answer, asked]);
	useEffect(() => {
		if (failed) said.current = false;
	}, [failed]);
	if (own !== undefined) return <Progress calls={calls} job={own} />;
	if (mine !== undefined && mine !== null) return <Text>{t("proposalDone", mine.archived, mine.left)}</Text>;
	if (!isOpen) return null;
	if (!canAnswer && !refreshing) return <Text>{t("cantAnswer")}</Text>;
	const count = picks.picks.length;
	const archive = async () => {
		if (calls === undefined || count === 0) return;
		const done = await action.run((ctx) => calls.archive({ batch: request, by: "agent", picks: picks.picks }, ctx));
		if (done.kind === "done") setStarted(true);
	};
	return (
		<div className={styles.card} data-tidy-proposal={read.kind} inert={refreshing}>
			{read.kind === "loading" ? (
				<Loading />
			) : rows.length === 0 ? (
				<Text>{t("proposalGone")}</Text>
			) : (
				<PickList picks={picks} places rows={rows} />
			)}
			<ErrorLine text={error ?? (read.kind === "failed" ? read.error : action.error)} />
			<div className={styles.acts}>
				<Button
					data-tidy-approve=""
					disabled={count === 0 || calls === undefined || !canAnswer}
					hierarchy="primary"
					onClick={() => void archive()}
					pending={action.pending || started}
				>
					{t("archive", count)}
				</Button>
				<Button
					disabled={!canAnswer || started}
					hierarchy="tertiary"
					onClick={() => void decline()}
					pending={pending}
				>
					{t("decline")}
				</Button>
			</div>
		</div>
	);
}
