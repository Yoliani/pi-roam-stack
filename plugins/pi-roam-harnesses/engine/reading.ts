// What a harness tells of itself in ACP, read into what `now.ts` keeps.

import { THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { asList, asRecord, asText, type Json } from "../acp/acp.ts";
import type { Command, Known, Limit, PlanStep } from "./now.ts";

const NAME_MAX = 200;
const COMMANDS_MAX = 300;
const PLAN_MAX = 100;

const short = (text: string, max = NAME_MAX) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** One of its settings with a list to choose from. */
export type Select = {
	readonly id: string;
	readonly current: string;
	readonly choices: readonly { readonly value: string; readonly name: string }[];
};

/** Its setting of `category`, or called so. */
export function selectIn(options: unknown, category: "model" | "mode" | "thought_level"): Select | undefined {
	const all = asList(options);
	const found = all.find((one) => one.category === category) ?? all.find(({ id }) => id === category);
	if (found === undefined || !Array.isArray(found.options)) return undefined;
	const choices = asList(found.options).flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]));
	return {
		id: asText(found.id),
		current: asText(found.currentValue),
		choices: choices.map(({ value, name }) => ({ value: asText(value), name: asText(name) || asText(value) })),
	};
}

/** Its own words for "whatever I take by myself": the choice without a model of its own already says that. */
const BY_ITSELF = "default";

export function knownIn(options: unknown): Known {
	const models = selectIn(options, "model");
	const efforts = effortsIn(options);
	return {
		models: (models?.choices ?? [])
			.filter(({ value }) => value !== "" && value !== BY_ITSELF && value.length <= 150)
			.map(({ value, name }) => ({
				id: value,
				name: short(name),
				window: 0,
				seen: 0,
				...(value === models?.current && { efforts }),
			})),
		window: 0,
	};
}

/** The efforts of the model it has now, by Pi's names. */
export function effortsIn(options: unknown): ThinkingLevel[] {
	const levels = selectIn(options, "thought_level")?.choices.map(({ value }) => value) ?? [];
	return THINKING_LEVELS.filter((level) => level !== "off" && levels.includes(level));
}

/** Pi has a `/compact` of its own, and a harness makes room by itself. */
const LEFT_OUT = ["compact"];

export const commandsIn = ({ availableCommands }: Json): Command[] =>
	asList(availableCommands)
		.map(({ name, description }) => ({ name: asText(name).replace(/^\//, ""), about: short(asText(description)) }))
		.filter(({ name }) => /^\S{1,100}$/.test(name) && !LEFT_OUT.includes(name))
		.slice(0, COMMANDS_MAX);

export const planIn = ({ entries }: Json): PlanStep[] =>
	asList(entries)
		.slice(0, PLAN_MAX)
		.map(({ content, status }) => ({
			text: short(asText(content), 500),
			state: status === "completed" ? "done" : status === "in_progress" ? "doing" : "todo",
		}));

/** The limits a harness tells (ACP's `quota/status`), the fullest first. The first pool is the plan itself: unnamed. */
export const limitsIn = ({ pools }: Json): Limit[] =>
	asList(pools)
		.flatMap((pool, at) => asList(pool.meters).map((meter) => ({ pool: at === 0 ? "" : asText(pool.label), meter })))
		.flatMap(({ pool, meter }) =>
			typeof meter.usedPercent !== "number"
				? []
				: [
						{
							name: short([pool, asText(meter.label)].filter((one) => one !== "").join(", ") || "Plan", 80),
							used: Math.round(meter.usedPercent),
							resetsAt: asText(meter.resetsAt),
						},
					],
		)
		.sort((a, b) => b.used - a.used)
		.slice(0, 10);

/** What is used of its context, and what the session cost so far in dollars (`undefined`: not told). */
export type Usage = { readonly used: number; readonly size: number; readonly cost: number | undefined };

export function usageIn({ used, size, cost }: Json): Usage | undefined {
	const { amount, currency } = asRecord(cost);
	if (typeof used !== "number" || typeof size !== "number") return undefined;
	return { used, size, cost: typeof amount === "number" && currency === "USD" ? amount : undefined };
}
