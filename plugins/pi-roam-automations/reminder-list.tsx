// The reminders on the page: those due, each with what can be done about it, and those to come.

import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useLinks, useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import styles from "./automations.module.css";
import { messages } from "./messages.ts";
import { ownZone, type ReminderCalls, whenWords } from "./on-page.ts";
import type { From, ReminderId, ReminderRow } from "./reminder.ts";
import { Marked } from "./told.tsx";

/** A reminder's words: an agent's with what they hide marked. */
export const ReminderText = ({ row: { text, from } }: { readonly row: Pick<ReminderRow, "text" | "from"> }) =>
	from === null ? text : <Marked text={text} />;

/** The session a reminder was set in: a link, or why there is none. */
export function FromSession({ from }: { readonly from: From }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Cast: a session is a workspace, by the same id.
	const workspace = from.session as string as WorkspaceId;
	const name = useTargetNames({ workspaces: from.state === "here" ? [workspace] : [] }).workspaces.get(
		workspace,
	)?.name;
	if (from.state !== "here")
		return (
			<span className={styles.quiet} data-reminder-from={from.state}>
				{t("reminderFrom", from.state)}
			</span>
		);
	return (
		<a
			aria-label={name === undefined ? undefined : `${t("openSession")}: ${name}`}
			className={styles.from}
			data-reminder-from="here"
			href={links.href({ kind: "workspace", workspace })}
		>
			{name ?? t("openSession")}
		</a>
	);
}

type ListProps = {
	readonly rows: readonly ReminderRow[];
	readonly onOpen: (reminder: ReminderId) => void;
};

export function DueReminders({ rows, onOpen, calls }: ListProps & { readonly calls: ReminderCalls }) {
	const { t } = useMessages(messages);
	const due = rows.filter((row) => row.due);
	if (due.length === 0) return null;
	return (
		<ul aria-label={t("dueReminders")} className={styles.due}>
			{due.map((row) => (
				<Due calls={calls} key={row.reminder} onOpen={onOpen} row={row} />
			))}
		</ul>
	);
}

function Due({
	row,
	onOpen,
	calls,
}: {
	readonly row: ReminderRow;
	readonly onOpen: (reminder: ReminderId) => void;
	readonly calls: ReminderCalls;
}) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	const { reminder, at, dueAt, when, from } = row;
	const snooze = (until: "hour" | { readonly tomorrowIn: string }) =>
		void action.run((ctx) => calls.snooze({ reminder, at, until }, ctx));
	return (
		<li className={styles.dueItem} data-reminder={reminder}>
			<div className={styles.dueWords}>
				<button className={styles.dueText} onClick={() => onOpen(reminder)} type="button">
					<ReminderText row={row} />
				</button>
				<span className={styles.dueFacts}>
					<span>
						{[t("wasDue", dueAt), when.kind === "clock" ? whenWords(when, t) : ""].filter(Boolean).join(" · ")}
					</span>
					{from === null ? null : <FromSession from={from} />}
				</span>
			</div>
			<div className={styles.acts}>
				<Button
					density="compact"
					hierarchy="secondary"
					onClick={() => void action.run((ctx) => calls.done({ reminder, at }, ctx))}
					pending={action.pending}
				>
					{t("reminderDone")}
				</Button>
				<Button density="compact" disabled={action.pending} hierarchy="tertiary" onClick={() => snooze("hour")}>
					{t("inAnHour")}
				</Button>
				<Button
					density="compact"
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => snooze({ tomorrowIn: ownZone() })}
				>
					{t("tomorrow")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</li>
	);
}

export function ComingReminders({ rows, onOpen }: ListProps) {
	const { t } = useMessages(messages);
	const id = useId();
	const coming = rows.filter((row) => !row.due);
	if (coming.length === 0) return null;
	return (
		<section aria-labelledby={id} className={styles.coming}>
			<Heading id={id} level={2} size={6}>
				{t("reminders")}
			</Heading>
			<ul className={styles.rows}>
				{coming.map((row) => (
					<li key={row.reminder}>
						<button
							className={styles.row}
							data-reminder={row.reminder}
							onClick={() => onOpen(row.reminder)}
							type="button"
						>
							<span className={styles.name}>
								<ReminderText row={row} />
							</span>
							<span className={styles.standing}>
								{row.at === row.dueAt ? t("comesAt", row.at) : t("putOff", row.at, row.dueAt)}
							</span>
							{row.when.kind === "clock" ? <Text className={styles.facts}>{whenWords(row.when, t)}</Text> : null}
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}
