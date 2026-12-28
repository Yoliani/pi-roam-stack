// The page: the person's automations, one of them with its history, and the form for a new or a changed one; and their
// reminders, those due at the top and those to come below the automations, with a form of their own. Which of them shows is in the address, so each has a link and Back goes from one to the other.

import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, ButtonLink, EmptyState, Heading, IconButton, Text } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { RouteShape, ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import {
	AddIcon,
	CalendarMonthIcon,
	ChevronLeftIcon,
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	useAction,
	useLinks,
	useMessages,
	useTargetNames,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import styles from "./automations.module.css";
import { BellIcon } from "./bell.tsx";
import type { AutomationsPage } from "./contract.ts";
import { AutomationForm } from "./form.tsx";
import { messages } from "./messages.ts";
import {
	type Calls,
	inOrder,
	isOpen,
	type ReminderCalls,
	resultWords,
	standingOf,
	useMine,
	useReminders,
	useRuns,
	whenWords,
} from "./on-page.ts";
import type { AutomationId, AutomationRow, RunRow } from "./own.ts";
import type { ReminderId, ReminderRow } from "./reminder.ts";
import { ReminderForm } from "./reminder-form.tsx";
import { ComingReminders, DueReminders } from "./reminder-list.tsx";
import { CommandText, RunsOn, TaskText, WorksIn } from "./told.tsx";

/** What the page shows. */
export type Shown =
	| { readonly kind: "list" }
	| { readonly kind: "new" }
	| { readonly kind: "one" | "edit"; readonly automation: AutomationId }
	| { readonly kind: "new-reminder" }
	| { readonly kind: "reminder"; readonly reminder: ReminderId };

const LIST: Shown = { kind: "list" };
const NEW = "new";
const EDIT = "edit";
/** No automation's id: those are UUIDs. */
const REMINDER = "reminder";

export const pageRoute: RouteShape<Shown> = {
	parse: ([first, second, ...rest]) => {
		if (rest.length > 0) return undefined;
		if (first === undefined) return { value: LIST, inner: [] };
		if (first === NEW) return second === undefined ? { value: { kind: "new" }, inner: [] } : undefined;
		if (first === REMINDER) {
			if (second === undefined) return undefined;
			if (second === NEW) return { value: { kind: "new-reminder" }, inner: [] };
			return { value: { kind: "reminder", reminder: second as ReminderId }, inner: [] };
		}
		// Any text: one that names no automation of the reader's says so.
		const automation = first as AutomationId;
		if (second === undefined) return { value: { kind: "one", automation }, inner: [] };
		return second === EDIT ? { value: { kind: "edit", automation }, inner: [] } : undefined;
	},
	format: (value) => {
		switch (value.kind) {
			case "list":
				return [];
			case "new":
				return [NEW];
			case "one":
				return [value.automation];
			case "edit":
				return [value.automation, EDIT];
			case "new-reminder":
				return [REMINDER, NEW];
			case "reminder":
				return [REMINDER, value.reminder];
		}
	},
};

export function AutomationsScreen({
	workspace,
	route,
}: Pick<ThingViewProps<typeof AutomationsPage, readonly [], Shown>, "workspace" | "route">) {
	const mine = useMine();
	const reminders = useReminders();
	const { t } = useMessages(messages);
	const shown = route.value;
	const { go, replace } = route;
	const body = () => {
		if (mine.kind === "loading" || reminders.kind === "loading") return null;
		if (mine.kind === "failed") return <ErrorLine text={mine.error} />;
		if (reminders.kind === "failed") return <ErrorLine text={reminders.error} />;
		const { value: rows, calls } = mine;
		if (shown.kind === "new-reminder" || shown.kind === "reminder") {
			const row =
				shown.kind === "reminder" ? reminders.value.find(({ reminder }) => reminder === shown.reminder) : undefined;
			if (shown.kind === "reminder" && row === undefined) return <Text>{t("noReminder")}</Text>;
			return (
				<ReminderForm calls={reminders.calls} key={row?.reminder ?? "new"} onEnd={() => replace(LIST)} row={row} />
			);
		}
		if (shown.kind === "list")
			return (
				<List
					onAdd={() => go({ kind: "new" })}
					onAddReminder={() => go({ kind: "new-reminder" })}
					onOpen={(automation) => go({ kind: "one", automation })}
					onOpenReminder={(reminder) => go({ kind: "reminder", reminder })}
					reminderCalls={reminders.calls}
					reminders={reminders.value}
					rows={rows}
				/>
			);
		if (shown.kind === "new")
			return (
				<AutomationForm
					calls={calls}
					key="new"
					onCancel={() => replace(LIST)}
					onSaved={(automation) => replace({ kind: "one", automation })}
					workspace={workspace}
				/>
			);
		const row = rows.find(({ automation }) => automation === shown.automation);
		if (row === undefined) return <Text>{t("notThere")}</Text>;
		const back = () => replace({ kind: "one", automation: row.automation });
		if (shown.kind === "edit")
			return (
				<AutomationForm
					calls={calls}
					key={row.automation}
					onCancel={back}
					onSaved={back}
					row={row}
					workspace={workspace}
				/>
			);
		return (
			<One
				calls={calls}
				key={row.automation}
				onEdit={() => go({ kind: "edit", automation: row.automation })}
				onRemoved={() => replace(LIST)}
				row={row}
			/>
		);
	};
	return (
		<div className={styles.page} data-automations-page={shown.kind}>
			<div className={styles.column}>
				{shown.kind === "list" ? null : (
					<Button className={styles.back} density="compact" hierarchy="tertiary" onClick={() => go(LIST)}>
						<ChevronLeftIcon />
						{t("back")}
					</Button>
				)}
				{body()}
			</div>
		</div>
	);
}

function List({
	rows,
	reminders,
	reminderCalls,
	onAdd,
	onAddReminder,
	onOpen,
	onOpenReminder,
}: {
	readonly rows: readonly AutomationRow[];
	readonly reminders: readonly ReminderRow[];
	readonly reminderCalls: ReminderCalls;
	readonly onAdd: () => void;
	readonly onAddReminder: () => void;
	readonly onOpenReminder: (reminder: ReminderId) => void;
	readonly onOpen: (automation: AutomationId) => void;
}) {
	const { t } = useMessages(messages);
	const where = useWhere(rows);
	const add = (
		<>
			<Button data-reminder-new="" hierarchy="secondary" iconStart={<BellIcon />} onClick={onAddReminder}>
				{t("addReminder")}
			</Button>
			<Button data-automation-new="" hierarchy="primary" iconStart={<AddIcon />} onClick={onAdd}>
				{t("add")}
			</Button>
		</>
	);
	if (rows.length === 0 && reminders.length === 0)
		return (
			<EmptyState.Root>
				<EmptyState.Illustration>
					<CalendarMonthIcon />
				</EmptyState.Illustration>
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={1}>{t("none")}</EmptyState.Title>
						<EmptyState.Description>{`${t("intro")} ${t("noneHint")}`}</EmptyState.Description>
					</EmptyState.Copy>
					<EmptyState.Actions>{add}</EmptyState.Actions>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	return (
		<>
			<div className={styles.head}>
				<div className={styles.title}>
					<Heading level={1} size={4}>
						{t("title")}
					</Heading>
					<Text className={styles.quiet}>{t("intro")}</Text>
				</div>
				<div className={styles.acts}>{add}</div>
			</div>
			<DueReminders calls={reminderCalls} onOpen={onOpenReminder} rows={reminders} />
			{rows.length === 0 ? <Text className={styles.quiet}>{t("none")}</Text> : null}
			<ul className={styles.rows}>
				{inOrder(rows, t).map(({ row, standing }) => (
					<li key={row.automation}>
						<button
							className={styles.row}
							data-automation={row.automation}
							data-standing={standing.kind}
							onClick={() => onOpen(row.automation)}
							type="button"
						>
							<span className={styles.name}>{row.name}</span>
							<span className={styles.standing} data-standing={standing.kind}>
								{standing.words}
							</span>
							<span className={styles.facts}>
								{[
									whenWords(row.when, t),
									row.command === null ? "" : t("commandFirst"),
									where(row),
									row.model?.model,
								]
									.filter(Boolean)
									.join(" · ")}
							</span>
						</button>
					</li>
				))}
			</ul>
			<ComingReminders onOpen={onOpenReminder} rows={reminders} />
		</>
	);
}

/** Where each of `rows` runs, in words, by the names their reader may see. */
function useWhere(rows: readonly AutomationRow[]): (row: AutomationRow) => string {
	const { t } = useMessages(messages);
	const at = ({ target }: AutomationRow) =>
		// Cast: a session is a workspace, by the same id.
		target.kind === "new" ? target.place : (target.session as string as WorkspaceId);
	const names = useTargetNames({ workspaces: rows.map(at) });
	return (row) => {
		const name = names.workspaces.get(at(row))?.name;
		if (row.target.kind === "new") return t("newIn", name ?? t("unknownPlace"));
		const unnamed =
			row.paused === "sessionGone"
				? "goneSession"
				: row.paused === "sessionArchived"
					? "awaySession"
					: "unknownSession";
		return t("wakes", name ?? t(unnamed));
	};
}
function One({
	row,
	calls,
	onEdit,
	onRemoved,
}: {
	readonly row: AutomationRow;
	readonly calls: Calls;
	readonly onEdit: () => void;
	readonly onRemoved: () => void;
}) {
	const { t } = useMessages(messages);
	const { automation } = row;
	const action = useAction(calls);
	const alone = useMemo(() => [row], [row]);
	const where = useWhere(alone)(row);
	const standing = standingOf(row, t);
	const act = (call: (ctx: Parameters<Calls["pause"]>[1]) => Promise<unknown>) => void action.run(call);
	const going = isOpen(row.last);
	return (
		<>
			<div className={styles.head}>
				<div className={styles.title}>
					<Heading level={1} size={4}>
						{row.name}
					</Heading>
					<Text className={styles.standing} data-standing={standing.kind}>
						{standing.words}
					</Text>
					{row.trouble === "" ? null : <Text className={styles.quiet}>{t("triesAgain")}</Text>}
				</div>
				<div className={styles.acts}>
					<IconButton aria-label={t("edit")} hierarchy="tertiary" onClick={onEdit}>
						<EditIcon />
					</IconButton>
					<ConfirmPopover
						act={t("remove")}
						onConfirm={async (ctx) => {
							await calls.remove({ automation }, ctx);
							onRemoved();
						}}
						text={t("removeText")}
						title={t("removeTitle", row.name)}
						trigger={
							<IconButton aria-label={t("remove")} hierarchy="tertiary">
								<DeleteIcon />
							</IconButton>
						}
					/>
				</div>
			</div>
			<div className={styles.acts}>
				{going ? (
					<Button
						hierarchy="secondary"
						onClick={() => act((ctx) => calls.stop({ automation }, ctx))}
						pending={action.pending}
					>
						{t("stop")}
					</Button>
				) : (
					<Button
						hierarchy="secondary"
						onClick={() => act((ctx) => calls.runNow({ automation }, ctx))}
						pending={action.pending}
					>
						{t(row.command === null ? "runNow" : "checkNow")}
					</Button>
				)}
				{row.paused !== "" ? (
					<Button
						hierarchy="primary"
						onClick={() => act((ctx) => calls.resume({ automation }, ctx))}
						pending={action.pending}
					>
						{t("resume")}
					</Button>
				) : row.nextAt === 0 && row.when.kind !== "github" ? null : (
					<Button
						hierarchy="secondary"
						onClick={() => act((ctx) => calls.pause({ automation }, ctx))}
						pending={action.pending}
					>
						{t("pause")}
					</Button>
				)}
			</div>
			<ErrorLine text={action.error} />
			<dl className={styles.terms}>
				<dt>{t("when")}</dt>
				<dd>{whenWords(row.when, t)}</dd>
				{row.command === null ? null : (
					<>
						<dt>{t("command")}</dt>
						<dd>
							<CommandText command={row.command} target={row.target} />
						</dd>
					</>
				)}
				<dt>{t("where")}</dt>
				<dd>
					{where}
					{row.target.kind === "new" ? (
						<span className={styles.quiet}>{t(row.archive ? "archives" : "keeps")}</span>
					) : null}
					{row.owner.kind === "agent" ? <span className={styles.quiet}>{t("byAgent")}</span> : null}
				</dd>
				{row.target.kind === "new" ? (
					<>
						<dt>{t("worksIn")}</dt>
						<dd>
							<WorksIn target={row.target} />
						</dd>
					</>
				) : null}
				<dt>{t("model")}</dt>
				<dd>
					{row.target.kind === "new" ? (
						<RunsOn target={row.target} />
					) : (
						<>
							{row.model === null ? null : <span>{row.model.model}</span>}
							<span className={row.model === null ? undefined : styles.quiet}>{t("sessionModel")}</span>
						</>
					)}
				</dd>
				<dt>{t("task")}</dt>
				<dd>
					<TaskText task={row.task} />
				</dd>
			</dl>
			<History automation={automation} />
		</>
	);
}

function History({ automation }: { readonly automation: AutomationId }) {
	const { t } = useMessages(messages);
	const runs = useRuns(automation);
	if (runs.kind === "loading") return null;
	return (
		<section aria-label={t("history")} className={styles.history}>
			<Heading level={2} size={6}>
				{t("history")}
			</Heading>
			{runs.kind === "failed" ? (
				<ErrorLine text={runs.error} />
			) : runs.value.length === 0 ? (
				<Text className={styles.quiet}>{t("noRuns")}</Text>
			) : (
				<>
					<ol className={styles.runs}>
						{runs.value.map((run) => (
							<Run key={run.run} run={run} />
						))}
					</ol>
					<Text className={styles.quiet}>{t("kept")}</Text>
				</>
			)}
		</section>
	);
}

/** Later than this after its time, a run says so, in ms. */
const LATE = 5 * 60_000;

const NO_READ = [] as const;

/** Brings archived session `session` back into `place`, as the person, and opens it: archived, nobody can read it. */
function Restore({ place, session }: { readonly place: WorkspaceId; readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useWorkspace(place, NO_READ);
	const move = hold.kind === "ready" ? hold.held.can.move : undefined;
	const action = useAction(move);
	if (move === undefined) return null;
	// Cast: a session is a workspace, by the same id.
	const workspace = session as string as WorkspaceId;
	const restore = async () => {
		const done = await action.run((ctx) => move.archiveWorkspace({ workspace, archived: false }, ctx));
		if (done.kind === "done") links.open({ kind: "workspace", workspace });
	};
	return (
		<span className={styles.restore}>
			<Button density="compact" hierarchy="tertiary" onClick={() => void restore()} pending={action.pending}>
				{t("restore")}
			</Button>
			<ErrorLine text={action.error} />
		</span>
	);
}

function Run({ run }: { readonly run: RunRow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const how =
		run.cause === "hand"
			? t("byHand")
			: run.cause === "github"
				? t("byGitHub")
				: run.at - run.dueAt > LATE
					? t("late")
					: "";
	const why = [t("runWhy", run.why), run.detail].filter(Boolean).join(": ");
	if (run.state === "quiet")
		return (
			<li className={styles.run} data-automation-run="quiet" data-automation-checks={run.checks}>
				<div className={styles.runHead}>
					<span className={styles.runState}>{t("quietChecks", run.checks)}</span>
					<span className={styles.quiet}>
						{run.checks === 1 ? t("ranAt", run.at) : t("quietFrom", run.at, run.endedAt)}
					</span>
				</div>
				{run.result === null ? null : (
					<Text className={styles.quiet}>
						{t(run.checks === 1 ? "ranCommand" : "lastResult", resultWords(run.result, t))}
					</Text>
				)}
			</li>
		);
	return (
		<li className={styles.run} data-automation-run={run.state}>
			<div className={styles.runHead}>
				<span className={styles.runState} data-run={run.state}>
					{t("runs", run.state)}
				</span>
				<span className={styles.quiet}>{[t("ranAt", run.at), how].filter(Boolean).join(" · ")}</span>
				{run.session === null ? null : run.away !== null ? (
					<Restore place={run.away} session={run.session} />
				) : (
					<ButtonLink
						density="compact"
						hierarchy={run.state === "waiting" ? "primary" : "tertiary"}
						href={links.href({ kind: "workspace", workspace: run.session as string as WorkspaceId })}
					>
						{t(run.state === "waiting" ? "answerIt" : "openSession")}
					</ButtonLink>
				)}
			</div>
			{run.events.length === 0 ? null : (
				<ul className={styles.events}>
					{run.events.map((each) => (
						<li key={`${each.event} ${each.url}`}>
							<a href={each.url} rel="noopener noreferrer" target="_blank">
								{each.number === 0 ? each.title : `#${each.number} ${each.title}`}
							</a>
							<span className={styles.quiet}>
								{each.event === "review" ? t("reviewAsked", each.by) : t("checksFailed", each.names.join(", "))}
							</span>
						</li>
					))}
				</ul>
			)}
			{run.result === null ? null : (
				<Text className={styles.quiet} data-automation-result="">
					{t("ranCommand", resultWords(run.result, t))}
				</Text>
			)}
			{why === "" ? null : <Text className={styles.why}>{why}</Text>}
			{run.answer === "" ? null : (
				// A picture is a link to it: the page loads nothing an answer names.
				<div className={styles.answer}>
					<Markdown breaks components={imageLinks} text={run.answer} />
				</div>
			)}
			{run.away !== null || run.tidy === "left" ? (
				<Text className={styles.quiet} data-automation-left={run.left}>
					{run.away !== null ? t("archived") : t("left", run.left)}
				</Text>
			) : null}
			{run.model === "" && run.skipped === 0 ? null : (
				<Text className={styles.quiet}>
					{[run.model, run.skipped === 0 ? "" : t("skipped", run.skipped)].filter(Boolean).join(" · ")}
				</Text>
			)}
		</li>
	);
}
