// A goal's terms as a person sets them, before they approve it or to change it: the captain's own to start with. What
// is typed is checked here as the server checks it, so the button that sends it says what is missing.

import { Field, Input, TextArea } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./captains.module.css";
import { BUDGET_MAX, type GoalTerms, LIMIT_MAX, PARTS_MAX } from "./contract.ts";
import { messages } from "./messages.ts";

/** The form's fields as typed; `metric` and `parts` stay what they are, a number or an outcome. */
type Draft = {
	readonly title: string;
	readonly baseline: string;
	readonly target: string;
	readonly unit: string;
	readonly parts: string;
	readonly proof: string;
	readonly crew: string;
	readonly budget: string;
};

type Name = keyof Draft;

const draftOf = ({ title, metric, parts, proof, crew, budget }: GoalTerms): Draft => ({
	title,
	baseline: String(metric?.baseline ?? ""),
	target: String(metric?.target ?? ""),
	unit: metric?.unit ?? "",
	parts: String(parts ?? ""),
	proof,
	crew: String(crew),
	budget: String(budget ?? ""),
});

/** `typed` as a number from `min` to `max`; `undefined` for anything else: "1,000" is one thing here, another there. */
function numberIn(typed: string, min: number, max: number, whole = false): number | undefined {
	const value = Number(typed.trim());
	if (typed.trim() === "" || !Number.isFinite(value) || value < min || value > max) return undefined;
	return whole && !Number.isInteger(value) ? undefined : value;
}

/** The terms `draft` says, or its first field that is wrong; `metric`: it has a number to move. */
export function termsOf(draft: Draft, metric: boolean): { readonly terms: GoalTerms } | { readonly wrong: Name } {
	const title = draft.title.trim();
	if (title === "" || title.length > 500) return { wrong: "title" };
	const baseline = numberIn(draft.baseline, -1e15, 1e15);
	const target = numberIn(draft.target, -1e15, 1e15);
	if (metric && baseline === undefined) return { wrong: "baseline" };
	if (metric && (target === undefined || target === baseline)) return { wrong: "target" };
	const unit = draft.unit.trim();
	if (unit.length > 40) return { wrong: "unit" };
	const parts = draft.parts.trim() === "" ? null : numberIn(draft.parts, 1, PARTS_MAX, true);
	if (parts === undefined) return { wrong: "parts" };
	const proof = draft.proof.trim();
	if (proof === "" || proof.length > 4_000) return { wrong: "proof" };
	const crew = numberIn(draft.crew, 1, LIMIT_MAX, true);
	if (crew === undefined) return { wrong: "crew" };
	const budget = draft.budget.trim() === "" ? null : numberIn(draft.budget, 0.01, BUDGET_MAX);
	if (budget === undefined) return { wrong: "budget" };
	const direction = target! > baseline! ? ("up" as const) : ("down" as const);
	return {
		terms: {
			title,
			metric: metric ? { unit, baseline: baseline!, target: target!, direction } : null,
			parts,
			proof,
			crew,
			budget,
		},
	};
}

/** A draft of `terms`: its fields to draw, and what it says now. */
export function useTerms(terms: GoalTerms) {
	const [draft, setDraft] = useState(() => draftOf(terms));
	const metric = terms.metric !== null;
	const now = termsOf(draft, metric);
	return {
		now,
		/** A budget is typed, also one that is no amount yet. */
		budgeted: draft.budget.trim() !== "",
		fields: (
			<GoalFields
				draft={draft}
				metric={metric}
				onChange={(name, value) => setDraft((before) => ({ ...before, [name]: value }))}
				wrong={"wrong" in now ? now.wrong : undefined}
			/>
		),
	};
}

function GoalFields({
	draft,
	metric,
	wrong,
	onChange,
}: {
	readonly draft: Draft;
	readonly metric: boolean;
	readonly wrong: Name | undefined;
	readonly onChange: (name: Name, value: string) => void;
}) {
	const { t } = useMessages(messages);
	const props = (name: Name) => ({
		"data-goal-field": name,
		onValueChange: (value: string) => onChange(name, value),
		value: draft[name],
	});
	const words = (name: "title" | "proof", rows: number) => (
		<Field.Root className={styles.field} invalid={wrong === name}>
			<Field.Label>{t("goalField", name)}</Field.Label>
			<TextArea {...props(name)} rows={rows} />
			{wrong === name ? <Field.Error match>{t("goalWrong", name)}</Field.Error> : null}
		</Field.Root>
	);
	const short = (name: Exclude<Name, "title" | "proof">, hint?: string) => (
		<Field.Root className={styles.shortField} invalid={wrong === name}>
			<Field.Label>{t("goalField", name)}</Field.Label>
			<Input {...props(name)} autoComplete="off" inputMode={name === "unit" ? "text" : "decimal"} />
			{wrong === name ? (
				<Field.Error match>{t("goalWrong", name)}</Field.Error>
			) : hint === undefined ? null : (
				<Field.Description>{hint}</Field.Description>
			)}
		</Field.Root>
	);
	return (
		<>
			{words("title", 2)}
			{metric ? (
				<div className={styles.fieldRow}>
					{short("baseline")}
					{short("target")}
					{short("unit")}
				</div>
			) : null}
			{words("proof", 3)}
			<div className={styles.fieldRow}>
				{short("crew", t("goalCrewHint", LIMIT_MAX))}
				{short("budget", t("goalNoBudget"))}
				{short("parts", t("goalNoParts"))}
			</div>
		</>
	);
}
