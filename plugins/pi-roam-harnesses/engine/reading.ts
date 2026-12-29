// What a harness tells of itself in ACP, read into what `now.ts` keeps.

import { asList, asRecord, asText, type Json } from "../acp/acp.ts";
import type { HarnessId } from "../harnesses.ts";
import type { Field, Given } from "./contract.ts";
import { groupsOf, levelsOf, type OwnModel, type Speed, traitsOf } from "./models.ts";
import { type Command, type Known, type Limit, type PlanStep, UNKNOWN } from "./now.ts";

const NAME_MAX = 200;
const COMMANDS_MAX = 300;
const PLAN_MAX = 100;

const short = (text: string, max = NAME_MAX) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/** One of its settings with a list to choose from. */
export type Select = {
	readonly id: string;
	readonly current: string;
	readonly choices: readonly { readonly value: string; readonly name: string; readonly about: string }[];
	/** What it says of the setting. */
	readonly about: string;
};

/** Its setting of `category`, or called so. */
export function selectIn(options: unknown, category: "model" | "mode" | "thought_level" | "speed"): Select | undefined {
	const all = asList(options);
	const found = all.find((one) => one.category === category) ?? all.find(({ id }) => id === category);
	if (found === undefined || !Array.isArray(found.options)) return undefined;
	const choices = asList(found.options).flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]));
	return {
		id: asText(found.id),
		current: asText(found.currentValue),
		choices: choices.map(({ value, name, description }) => ({
			value: asText(value),
			name: asText(name) || asText(value),
			about: asText(description),
		})),
		about: asText(found.description),
	};
}

/** Its own words for "whatever I take by myself": the choice without a model of its own already says that. */
export const BY_ITSELF = "default";

/** What the harness tells of its models: of the one it has now also its efforts and speeds. */
export function knownIn(harness: HarnessId, options: unknown): Known {
	const models = selectIn(options, "model");
	const listed = (models?.choices ?? []).filter(
		({ value }) => value !== "" && value !== BY_ITSELF && value.length <= 150,
	);
	return {
		...UNKNOWN,
		models: groupsOf(harness, listed).map((group): OwnModel => {
			const isNow = [group.id, ...group.variants.map(({ id }) => id)].includes(models?.current ?? "");
			const told = traitsOf(group);
			const efforts = selectIn(options, "thought_level") === undefined ? undefined : effortsIn(options);
			const own = efforts ?? told.efforts ?? [];
			return {
				id: group.id,
				name: short(group.name),
				window: 0,
				seen: 0,
				...told,
				...(isNow && { efforts: own, speeds: speedsIn(options, own) ?? told.speeds ?? [], isUsed: true }),
			};
		}),
	};
}

/** The efforts of the model it has now, by Pi's names. */
export const effortsIn = (options: unknown) =>
	levelsOf(selectIn(options, "thought_level")?.choices.map(({ value }) => value) ?? []);

/** Its normal speed, in its setting: the first one, as ACP asks for the slowest first. */
export const normalSpeed = (speed: Select): string =>
	(speed.choices.find(({ value }) => value === "off") ?? speed.choices[0])?.value ?? "";

/** A speed as choices name it: a setting that is only on or off is `fast`. */
export const speedNamed = (value: string): string => (value === "on" ? "fast" : value.toLowerCase());

/** The speeds of the model it has now beside its normal one; `undefined`: it has no such setting. */
function speedsIn(options: unknown, efforts: Speed["efforts"]): Speed[] | undefined {
	const speed = selectIn(options, "speed");
	return speed?.choices
		.filter(({ value }) => value !== normalSpeed(speed) && /^[a-z]{2,20}$/i.test(value))
		.map(({ value, name, about }) => {
			const id = speedNamed(value);
			return { id, name: name === "On" ? "Fast" : short(name), about: short(about), times: 0, efforts };
		});
}

/** Whether the model it has now takes pictures, where it says that of each model (Devin). */
export function modelTakesPictures(options: unknown): boolean {
	const model = asList(options).find(({ category, id }) => category === "model" || id === "model");
	const choices = asList(model?.options).flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]));
	const now = choices.find(({ value }) => value === model?.currentValue);
	return asRecord(now?._meta)["cognition.ai/supportsImages"] !== false;
}

/** The most fields and options a person is shown. */
const FIELDS_MAX = 20;
const OPTIONS_MAX = 100;

/** The fields of an ACP form; `undefined`: it can't be shown whole, so it can't be answered here. */
export function fieldsIn(schema: unknown): Field[] | undefined {
	const { properties, required } = asRecord(schema);
	const needed = Array.isArray(required) ? required : [];
	const all = Object.entries(asRecord(properties));
	if (all.length === 0 || all.length > FIELDS_MAX) return undefined;
	const fields = all.flatMap(([id, one]): Field[] => {
		const field = asRecord(one);
		const kind = KINDS[asText(field.type)];
		if (kind === undefined || id.length > 200) return [];
		const items = kind === "many" ? asRecord(field.items) : field;
		const options = optionsIn(items);
		if (options.length > OPTIONS_MAX || options.some(({ value }) => value.length > 1_000)) return [];
		if (kind === "many" && options.length === 0) return [];
		const first = Array.isArray(field.default) ? field.default : field.default == null ? [] : [field.default];
		return [
			{
				id,
				title: short(asText(field.title) || id, 1_000),
				about: short(asText(field.description), 4_000),
				kind: kind === "text" && options.length > 0 ? "one" : kind,
				options,
				isNeeded: needed.includes(id),
				first: (kind === "yes" ? (field.default === true ? ["yes"] : []) : first)
					.map(String)
					.filter((value) => value.length <= 4_000),
			},
		];
	});
	return fields.length === all.length ? fields : undefined;
}

const KINDS: Readonly<Record<string, Field["kind"] | undefined>> = {
	string: "text",
	number: "number",
	integer: "number",
	boolean: "yes",
	array: "many",
};

function optionsIn(field: Json): Field["options"] {
	const named = asList(field.oneOf ?? field.anyOf);
	if (named.length > 0)
		return named.map((one) => ({
			value: asText(one.const),
			name: short(asText(one.title) || asText(one.const), 1_000),
			about: short(asText(one.description), 2_000),
		}));
	const values = Array.isArray(field.enum) ? field.enum.map(asText) : [];
	return values.map((value) => ({ value, name: value, about: "" }));
}

/** What a person gave, as ACP takes it; `undefined`: a field that is needed has nothing, or a value isn't one of it. */
export function contentFor(fields: readonly Field[], given: readonly Given[]): Json | undefined {
	const content: Json = {};
	for (const { id, kind, options, isNeeded } of fields) {
		// Not ticked is a no.
		if (kind === "yes") {
			content[id] = given.some((one) => one.id === id && one.values.includes("yes"));
			continue;
		}
		const values = given.find((one) => one.id === id)?.values.filter((value) => value !== "") ?? [];
		if (values.length === 0) {
			if (isNeeded) return undefined;
			continue;
		}
		const [value = ""] = values;
		if (options.length > 0 && !values.every((one) => options.some((option) => option.value === one)))
			return undefined;
		if (kind === "number" && !Number.isFinite(Number(value))) return undefined;
		content[id] = kind === "many" ? values : kind === "number" ? Number(value) : value;
	}
	return content;
}

/** Pi has a `/compact` of its own, and a harness makes room by itself. */
const LEFT_OUT = ["compact"];

export const commandsIn = ({ availableCommands }: Json, refused: readonly string[] = []): Command[] =>
	asList(availableCommands)
		.map(({ name, description }) => ({ name: asText(name).replace(/^\//, ""), about: short(asText(description)) }))
		.filter(({ name }) => /^\S{1,100}$/.test(name) && !LEFT_OUT.includes(name) && !refused.includes(name))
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
