// A captain's goals: a button at the top of its screen, and the sheet it opens. There a person approves, changes or
// declines what the captain proposes, sees how far the goal at work is and what was recorded, and pauses, resumes or
// ends it.

import { Button, Field, Heading, Input, Meter, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	ErrorLine,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useId, useState } from "react";
import { BudgetCaution } from "./budget.tsx";
import type { useCrewThing } from "./captain-screen.tsx";
import styles from "./captains.module.css";
import type { Goal, GoalStep } from "./contract.ts";
import { useTerms } from "./goal-form.tsx";
import { isReached, isSpent, openIn, shareOf } from "./goals.ts";
import { messages } from "./messages.ts";

type HeldCrew = NonNullable<ReturnType<typeof useCrewThing>>;

/** The button that opens the goals, saying where the one that matters stands; nothing while there never was one. */
export function GoalButton({ crew, onOpen }: { readonly crew: HeldCrew | undefined; readonly onOpen: () => void }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const goals = crew?.data.goals ?? [];
	if (goals.length === 0) return null;
	const { running, proposed } = openIn(goals);
	const share = running === undefined ? undefined : shareOf(running);
	const words =
		proposed !== undefined
			? t("goalToApprove")
			: running === undefined
				? t("goals")
				: running.status === "paused"
					? t("goalPaused")
					: isReached(running)
						? t("goalReached")
						: share === undefined
							? t("goal")
							: t("goalAt", share);
	// On a phone the name needs the room, and what waits for a yes is written out above the message box.
	const isShort = narrow && proposed !== undefined;
	return (
		<Button
			className={narrow ? styles.phoneGoal : styles.goalButton}
			aria-label={isShort ? words : undefined}
			data-captain-goal={proposed === undefined ? (running?.status ?? "") : "proposed"}
			density="compact"
			hierarchy={proposed === undefined ? "tertiary" : "secondary"}
			onClick={onOpen}
		>
			{isShort ? t("goal") : words}
		</Button>
	);
}

/** The goals of captain `captain`, whose crew thing is `crew`. */
export function GoalSheet({
	captain,
	crew,
	onClose,
}: {
	readonly captain: WorkspaceId;
	readonly crew: HeldCrew;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { goals, limit } = crew.data;
	// Read only while the sheet is open.
	const steps = useWatch(crew.can.read?.steps) ?? [];
	const { running, proposed } = openIn(goals);
	const past = goals.filter((goal) => goal !== running && goal !== proposed);
	const stepsOf = ({ goal }: Goal) => steps.filter((step) => step.goal === goal);
	return (
		<SheetFrame onClose={onClose} title={t("goals")}>
			<div className={styles.goals} data-captain-goals="">
				{proposed === undefined ? null : (
					// Another proposal, or another word on it, starts the form anew.
					<Proposal
						captain={captain}
						crew={crew}
						goal={proposed}
						key={`${proposed.goal}:${proposed.revision}`}
						limit={limit}
						running={running}
					/>
				)}
				{running === undefined ? null : (
					<Running
						captain={captain}
						crew={crew}
						goal={running}
						key={running.goal}
						limit={limit}
						steps={stepsOf(running)}
					/>
				)}
				{past.length === 0 ? null : (
					<section className={styles.goal}>
						<Heading level={3} size={6}>
							{t("goalsBefore")}
						</Heading>
						{past.map((goal) => (
							<details className={styles.pastGoal} data-goal-past={goal.goal} key={goal.goal}>
								<summary>
									{goal.terms.title} <span className={styles.about}>{t("goalStatus", goal.status)}</span>
								</summary>
								<Figures goal={goal} />
								<History goal={goal} steps={stepsOf(goal)} />
							</details>
						))}
					</section>
				)}
				{proposed === undefined && running === undefined ? <Text>{t("noGoal")}</Text> : null}
			</div>
		</SheetFrame>
	);
}

type Shown = { readonly captain: WorkspaceId; readonly crew: HeldCrew; readonly goal: Goal; readonly limit: number };

/** A goal the captain proposes: its terms to change, and yes or no. */
function Proposal({ captain, crew, goal, limit, running }: Shown & { readonly running: Goal | undefined }) {
	const { t } = useMessages(messages);
	const label = useId();
	const action = useAction(crew);
	const edit = crew.can.edit;
	const { now, fields, budgeted } = useTerms(goal.terms);
	const [note, setNote] = useState("");
	const seen = { goal: goal.goal, revision: goal.revision, note: note.trim() };
	return (
		<section aria-labelledby={label} className={styles.goal} data-goal-proposal={goal.goal}>
			<Heading id={label} level={3} size={6}>
				{t("goalProposed")}
			</Heading>
			{edit === undefined ? (
				<>
					<Text>{goal.terms.title}</Text>
					<Terms goal={goal} />
					{goal.terms.budget === null ? null : (
						<BudgetCaution captain={captain} worked={crew.data.spent.unpriced} />
					)}
				</>
			) : (
				<>
					{fields}
					{budgeted ? <BudgetCaution captain={captain} worked={crew.data.spent.unpriced} /> : null}
					<Field.Root className={styles.field}>
						<Field.Label>{t("goalNote")}</Field.Label>
						<Input
							autoComplete="off"
							data-goal-note=""
							maxLength={1_000}
							onValueChange={(value: string) => setNote(value)}
							value={note}
						/>
					</Field.Root>
					<Text className={styles.about} data-goal-effect="">
						{[
							"terms" in now && now.terms.crew > limit
								? t("goalRaises", limit, now.terms.crew)
								: t("goalKeeps", limit),
							...(running === undefined ? [] : [t("goalReplaces", running.terms.title)]),
						].join(" ")}
					</Text>
					<div className={styles.acts}>
						<Button
							data-goal-approve=""
							disabled={!("terms" in now)}
							hierarchy="primary"
							onClick={() => {
								if ("terms" in now) void action.run((ctx) => edit.agree({ ...seen, terms: now.terms }, ctx));
							}}
							pending={action.pending}
						>
							{t("goalApprove")}
						</Button>
						<Button
							data-goal-decline=""
							disabled={action.pending}
							hierarchy="secondary"
							onClick={() => void action.run((ctx) => edit.settle({ ...seen, to: "declined" }, ctx))}
						>
							{t("goalDecline")}
						</Button>
					</div>
					<ErrorLine text={action.error} />
				</>
			)}
		</section>
	);
}

/** The goal at work or paused: how far it is, what a person may do, and its history. */
function Running({ captain, crew, goal, limit, steps }: Shown & { readonly steps: readonly GoalStep[] }) {
	const { t } = useMessages(messages);
	const label = useId();
	const action = useAction(crew);
	const [changing, setChanging] = useState(false);
	const edit = crew.can.edit;
	const paused = goal.status === "paused";
	const seen = { goal: goal.goal, revision: goal.revision, note: "" };
	return (
		<section aria-labelledby={label} className={styles.goal} data-goal-running={goal.goal}>
			<Heading id={label} level={3} size={6}>
				{goal.terms.title}
			</Heading>
			{paused ? <Text>{t("goalPausedWhat")}</Text> : null}
			{isReached(goal) ? <Text>{t("goalReachedWhat")}</Text> : null}
			<Figures goal={goal} />
			{edit === undefined ? null : changing ? (
				<Change
					captain={captain}
					crew={crew}
					goal={goal}
					key={goal.revision}
					limit={limit}
					onDone={() => setChanging(false)}
				/>
			) : (
				<>
					<div className={styles.acts}>
						<Button
							data-goal-pause=""
							hierarchy="secondary"
							onClick={() =>
								void action.run((ctx) => edit.settle({ ...seen, to: paused ? "active" : "paused" }, ctx))
							}
							pending={action.pending}
						>
							{t(paused ? "goalResume" : "goalPause")}
						</Button>
						<Button data-goal-change="" hierarchy="secondary" onClick={() => setChanging(true)}>
							{t("goalChange")}
						</Button>
						<ConfirmPopover
							act={t("goalEnd")}
							data={{ "data-goal-end-confirm": "" }}
							onConfirm={async (ctx) => {
								await edit.settle({ ...seen, to: "ended" }, ctx);
							}}
							text={t("goalEndWhat")}
							title={t("goalEndAsk")}
							trigger={
								<Button data-goal-end="" hierarchy="tertiary">
									{t("goalEnd")}
								</Button>
							}
						/>
					</div>
					<ErrorLine text={action.error} />
				</>
			)}
			<Terms goal={goal} />
			<History goal={goal} steps={steps} />
		</section>
	);
}

/** The form that changes a goal at work. */
function Change({ captain, crew, goal, limit, onDone }: Shown & { readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(crew);
	const { now, fields, budgeted } = useTerms(goal.terms);
	const edit = crew.can.edit;
	const raises = "terms" in now && now.terms.crew > limit && now.terms.crew > goal.terms.crew;
	return (
		<div className={styles.goal} data-goal-changing="">
			{fields}
			{budgeted ? <BudgetCaution captain={captain} worked={crew.data.spent.unpriced} /> : null}
			{raises ? <Text className={styles.about}>{t("goalRaises", limit, now.terms.crew)}</Text> : null}
			<div className={styles.acts}>
				<Button
					data-goal-save=""
					disabled={!("terms" in now) || edit === undefined}
					hierarchy="primary"
					onClick={() => {
						if (!("terms" in now) || edit === undefined) return;
						const { terms } = now;
						void action
							.run((ctx) => edit.agree({ goal: goal.goal, revision: goal.revision, terms, note: "" }, ctx))
							.then((reply) => {
								if (reply?.kind === "done") onDone();
							});
					}}
					pending={action.pending}
				>
					{t("goalSave")}
				</Button>
				<Button disabled={action.pending} hierarchy="tertiary" onClick={onDone}>
					{t("goalCancel")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** One line of `share`, 0 to 1, under its words. */
function Bar({
	share,
	semantic = "neutral",
	children,
}: {
	readonly share: number;
	readonly semantic?: "neutral" | "warning" | "negative";
	readonly children: ReactNode;
}) {
	const label = useId();
	return (
		<div className={styles.bar}>
			<Text id={label}>{children}</Text>
			<Meter.Root aria-labelledby={label} semantic={semantic} value={share * 100}>
				<Meter.Track>
					<Meter.Indicator />
				</Meter.Track>
			</Meter.Root>
		</div>
	);
}

/** How far `goal` is: its number, its parts, and what was spent on it. */
function Figures({ goal }: { readonly goal: Goal }) {
	const { t } = useMessages(messages);
	const { metric, parts, budget } = goal.terms;
	const { spent, done, value } = goal;
	return (
		<>
			{metric === null ? null : (
				<Bar share={shareOf(goal) ?? 0}>
					{t("goalNumber", value ?? metric.baseline, metric.baseline, metric.target, metric.unit)}
				</Bar>
			)}
			{parts === null ? null : <Bar share={Math.min(1, done / parts)}>{t("goalParts", done, parts)}</Bar>}
			{budget === null ? (
				spent === 0 && !goal.unpriced ? null : (
					<Text className={styles.about}>{t("goalSpent", spent)}</Text>
				)
			) : (
				<Bar
					semantic={isSpent(goal) ? "negative" : spent >= budget * 0.8 ? "warning" : "neutral"}
					share={Math.min(1, spent / budget)}
				>
					{t("goalSpentOf", spent, budget)}
				</Bar>
			)}
			{isSpent(goal) && (goal.status === "active" || goal.status === "paused") ? (
				<Text data-goal-spent="">{t("goalSpentWhat")}</Text>
			) : null}
			{goal.unpriced ? (
				<Text className={styles.about}>{t(budget === null ? "unpricedWhat" : "budgetGoalFree")}</Text>
			) : null}
			{budget === null ? null : <Text className={styles.about}>{t("budgetCounts")}</Text>}
		</>
	);
}

/** What was agreed, besides what the figures say. */
function Terms({ goal: { terms } }: { readonly goal: Goal }) {
	const { t } = useMessages(messages);
	return (
		<dl className={styles.terms}>
			<dt>{t("goalField", "proof")}</dt>
			<dd>{terms.proof}</dd>
			<dt>{t("goalField", "crew")}</dt>
			<dd>{terms.crew}</dd>
			{terms.budget === null ? null : (
				<>
					<dt>{t("goalField", "budget")}</dt>
					<dd>{t("goalMoney", terms.budget)}</dd>
				</>
			)}
		</dl>
	);
}

/** What happened to `goal`, the newest first. */
function History({ goal, steps }: { readonly goal: Goal; readonly steps: readonly GoalStep[] }) {
	const { t } = useMessages(messages);
	const { metric, parts } = goal.terms;
	if (steps.length === 0) return null;
	return (
		<ol aria-label={t("goalHistory")} className={styles.steps}>
			{steps.map((step) => {
				const figures = [
					...(step.value === null ? [] : [t("goalValue", step.value, metric?.unit ?? "")]),
					...(step.done === null || parts === null ? [] : [t("goalDone", step.done, parts)]),
					...(step.met ? [t("goalMet")] : []),
				];
				return (
					<li data-goal-step={step.kind} key={step.seq}>
						<div className={styles.stepHead}>
							<strong>{figures.length === 0 ? t("goalStep", step.kind) : figures.join(" · ")}</strong>
							<TimeAgo at={step.at} className={styles.about} />
						</div>
						{step.note === "" ? null : <Text>{step.note}</Text>}
						{step.evidence === "" ? null : (
							<Text className={styles.about}>{t("goalEvidence", step.evidence)}</Text>
						)}
					</li>
				);
			})}
		</ol>
	);
}
