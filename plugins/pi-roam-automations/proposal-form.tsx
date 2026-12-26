// The card of an automation an agent proposes, in the chat and the Inbox: all of it, and one press that makes it as the
// person who presses, with their rights. Making it names the request, so a press that was cut off, or a page loaded
// anew, makes no second one.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type RequestFormProps,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import styles from "./automations.module.css";
import { messages } from "./messages.ts";
import { usePageTarget, whenWords } from "./on-page.ts";
import { type AutomationId, Mine } from "./own.ts";
import type { Proposal } from "./proposal.ts";

type Props = RequestFormProps<Static<typeof Proposal.input>, Static<typeof Proposal.answer>>;

const NO_READ = [] as const;

export function ProposalForm(props: Props) {
	const { input, mine, canAnswer, refreshing, status, pending, answer, decline, request, failed } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
	const page = usePageTarget();
	const hold = useHeld(Mine, {}, NO_READ);
	const calls = hold.kind === "ready" ? hold.held.plain : undefined;
	const making = useAction(calls);
	// Made, but the request isn't answered yet: it takes no reply while it is read again.
	const [made, setMade] = useState<AutomationId>();
	useEffect(() => {
		if (made === undefined || !canAnswer || refreshing || pending || failed) return;
		void answer({ automation: made });
	}, [made, canAnswer, refreshing, pending, failed, answer]);
	const { draft } = input;
	const { target } = draft;
	const at = (target.kind === "new" ? target.place : target.session) as string as WorkspaceId;
	const usual = useNearestDefaults(at);
	const own = usual.kind === "ready" ? usual.defaults?.model?.model : undefined;
	const where = useTargetNames({ workspaces: [at] }).workspaces.get(at)?.name;
	if (mine !== undefined && mine !== null)
		return page === undefined ? null : (
			<ButtonLink
				className={styles.back}
				density="compact"
				hierarchy="tertiary"
				href={links.href(page, { kind: "piece", piece: [mine.automation] })}
			>
				{t("approved")}
			</ButtonLink>
		);
	return (
		<div className={styles.proposal} data-automation-proposal="" inert={refreshing}>
			<dl className={styles.terms}>
				<dt>{t("when")}</dt>
				<dd>{whenWords(draft.when, t)}</dd>
				<dt>{t("where")}</dt>
				<dd>
					{target.kind === "new"
						? t("newIn", where ?? t("unknownPlace"))
						: t("wakes", where ?? t("unknownSession"))}
					{target.kind === "new" ? (
						<span className={styles.quiet} data-automation-archives={draft.archive ? "" : undefined}>
							{t(draft.archive ? "archives" : "keeps")}
						</span>
					) : null}
					{target.kind === "new" && target.location?.kind === "folder" ? (
						<span className={styles.quiet}>{target.location.location.folder}</span>
					) : null}
				</dd>
				<dt>{t("model")}</dt>
				<dd>
					{target.kind === "session"
						? t("sessionModel")
						: target.model === null
							? (own ?? (usual.kind === "ready" ? t("noModel") : null))
							: target.model.model}
					{target.kind === "new" && target.model === null && own !== undefined ? (
						<span className={styles.quiet}>{t("placeDefault")}</span>
					) : null}
				</dd>
				<dt>{t("task")}</dt>
				<dd className={styles.task}>{draft.task}</dd>
			</dl>
			{status !== "open" ? null : !canAnswer && !refreshing ? (
				<Text>{t("cantApprove")}</Text>
			) : (
				<>
					<Text className={styles.quiet}>{`${t("proposalNote")} ${t("rights")}`}</Text>
					<div className={styles.acts}>
						<Button
							data-automation-approve=""
							disabled={calls === undefined || !canAnswer}
							hierarchy="primary"
							onClick={() =>
								calls &&
								void making.run(async (ctx) => setMade((await calls.make({ draft, request }, ctx)).automation))
							}
							pending={making.pending || pending || made !== undefined}
						>
							{t("approve")}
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
