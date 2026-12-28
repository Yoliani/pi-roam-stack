// A harness's own models as people choose them: a model, its efforts, its speeds. Read from what the harness lists, either
// by a command of its own (`lists.ts`) or as it works (`reading.ts`).
//
// Antigravity and Devin have effort and speed in a model's id and name ("GPT-5.4 High Thinking Fast"): those of one model
// are one here, its `variants`, and `variantFor` finds the exact id again among the ones listed.

import { arr, bool, int, num, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { HARNESSES, type HarnessId } from "../harnesses.ts";

/** A speed beside a model's normal one. */
export const Speed = obj({
	/** As a choice names it: `fast`. */
	id: str({ max: 20 }),
	name: str(),
	/** What the harness says of it, in its words; `""`: nothing. */
	about: str(),
	/** How many times the normal price the harness lists for it; 0: it lists none. */
	times: num(),
	/** Pi's names of the efforts it has at this speed. */
	efforts: arr(ThinkingLevel),
});
export type Speed = Static<typeof Speed>;

export const OwnModel = obj({
	id: str(),
	name: str(),
	/** The size of its context; 0: not told. */
	window: int({ min: 0 }),
	/** The day it was last told of. */
	seen: int({ min: 0 }),
	/** By Pi's names, `off` for none; not there: not told yet. */
	efforts: opt(arr(ThinkingLevel)),
	/** The effort its maker starts it with. */
	first: opt(ThinkingLevel),
	/** Not there: not told yet. */
	speeds: opt(arr(Speed)),
	/** It was at work: what it told then counts more than a list. */
	isUsed: opt(bool()),
});
export type OwnModel = Static<typeof OwnModel>;

/** A model as a harness lists it. */
export type Listed = { readonly value: string; readonly name: string; readonly price?: number };

/** One of the ids that are the same model: `effort` and `speed` in its harness's words, `""`: its id names none. */
export type Variant = {
	readonly id: string;
	readonly base: string;
	readonly name: string;
	readonly effort: string;
	readonly speed: string;
	readonly price: number;
};

/** A model with its variants; none: its id is the whole choice. */
export type Group = { readonly id: string; readonly name: string; readonly variants: readonly Variant[] };

const SPEEDS = ["fast", "priority", "ultrafast"];
const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
/** What ids say for a speed: Devin's say `priority` for its Fast, and `lightning` for Ultrafast. */
const SPEEDS_IN_ID = [...SPEEDS, "lightning"];
/** The words between an effort and the end that belong to the model. */
const KEPT = ["1m"];
/** Devin's pairs of models: effort and speed are the first one's. */
const PAIR = { name: " + ", id: "-sidekick-" };

const split = (text: string, by: string): readonly [string, string] => {
	const at = text.indexOf(by);
	return at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at)];
};

function variantOf({ value, name, price = 0 }: Listed): Variant {
	const [lead, rest] = split(name, PAIR.name);
	// "Gemini (High)" as "Gemini High".
	const words = (rest === "" ? lead.replace(/ \((\w+)\)$/, " $1") : lead).split(" ");
	const kept: string[] = [];
	let [effort, speed] = ["", ""];
	while (words.length > 1) {
		const word = words.at(-1)!.toLowerCase();
		const before = words.at(-2)!.toLowerCase();
		if (KEPT.includes(word)) kept.unshift(words.pop()!);
		else if (speed === "" && SPEEDS.includes(word)) speed = words.pop()!.toLowerCase();
		else if (effort === "" && EFFORTS.includes(word)) effort = words.pop()!.toLowerCase();
		else if (
			effort === "" &&
			word === "thinking" &&
			words.length > 2 &&
			(before === "no" || EFFORTS.includes(before))
		) {
			effort = before === "no" ? "none" : before;
			words.splice(-2);
		} else break;
	}
	if (effort === "" && speed === "") return { id: value, base: value, name, effort, speed, price };
	const [id, more] = split(value, PAIR.id);
	const parts = id.split("-");
	const ends: string[] = [];
	let [hasEffort, hasSpeed] = [effort !== "", speed !== ""];
	while (parts.length > 1) {
		const part = parts.at(-1)!;
		if (KEPT.includes(part)) ends.unshift(part);
		else if (hasEffort && EFFORTS.includes(part)) hasEffort = false;
		else if (hasSpeed && SPEEDS_IN_ID.includes(part)) hasSpeed = false;
		// A speed only its id tells: no choice, but not the same model either.
		else if (hasEffort && SPEEDS_IN_ID.includes(part)) ends.unshift(part);
		else break;
		parts.pop();
	}
	return {
		id: value,
		base: [...parts, ...ends].join("-") + more,
		name: [...words, ...kept].join(" ") + rest,
		effort,
		speed,
		price,
	};
}

/** What `harness` lists, each model once, in its order. */
export function groupsOf(harness: HarnessId, listed: readonly Listed[]): Group[] {
	const alone = ({ value, name }: Listed): Group => ({ id: value, name, variants: [] });
	if (HARNESSES[harness].effortInId !== true) return listed.map(alone);
	const groups = new Map<string, Variant[]>();
	for (const one of listed) {
		const variant = variantOf(one);
		groups.set(variant.base, [...(groups.get(variant.base) ?? []), variant]);
	}
	return [...groups].flatMap(([id, variants]): Group[] => {
		const speeds = new Set(variants.map(({ speed }) => speed));
		const isClear = new Set(variants.map(({ effort, speed }) => `${effort} ${speed}`)).size === variants.length;
		// One alone, or whose words fit twice, stays as it is listed: nothing is guessed.
		if (variants.length === 1 || !isClear || (!speeds.has("") && speeds.size > 1))
			return variants.map((one) => alone(listed.find(({ value }) => value === one.id)!));
		const [{ name, speed }] = variants as [Variant, ...Variant[]];
		if (speeds.has("")) return [{ id, name, variants }];
		// Only there at one speed: that is no choice, so its name says it.
		const [lead, rest] = split(name, PAIR.name);
		return [
			{ id, name: `${lead} ${capital(speed)}${rest}`, variants: variants.map((one) => ({ ...one, speed: "" })) },
		];
	});
}

/** The variant of `model` in what `harness` lists that is nearest to `level` at `speed`; `undefined`: `model` has none. */
export function variantFor(
	harness: HarnessId,
	listed: readonly Listed[],
	model: string,
	level: ThinkingLevel | undefined,
	speed: string,
): Variant | undefined {
	if (HARNESSES[harness].effortInId !== true) return undefined;
	const all = listed.map(variantOf).filter(({ base }) => base === model);
	const atSpeed = all.filter((one) => one.speed === speed);
	const normal = all.filter((one) => one.speed === "");
	const from = [atSpeed, normal, all].find((some) => some.length > 0) ?? [];
	// None asked for: the one that names none, else its middle.
	const plain = level === undefined ? from.find(({ effort }) => effort === "") : undefined;
	const wanted = nearest(levelsOf(from.map(({ effort }) => effort)), level ?? "medium");
	return plain ?? from.find(({ effort }) => levelOf(effort) === wanted) ?? from[0];
}

/** Pi's name of a harness's effort; `undefined`: Pi has none. */
export function levelOf(effort: string): ThinkingLevel | undefined {
	const name = effort === "none" ? "off" : effort;
	return THINKING_LEVELS.find((level) => level === name && effort !== "off");
}

/** The efforts Pi has a name for, lowest first. */
export function levelsOf(efforts: readonly string[]): ThinkingLevel[] {
	const levels = efforts.map(levelOf);
	return THINKING_LEVELS.filter((level) => levels.includes(level));
}

/** As Pi's picker shows a choice: `level` itself, else the next one up, else the highest. */
export function nearest(levels: readonly ThinkingLevel[], level: ThinkingLevel): ThinkingLevel | undefined {
	const from = THINKING_LEVELS.indexOf(level);
	return levels.find((one) => THINKING_LEVELS.indexOf(one) >= from) ?? levels.at(-1);
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** What a group's variants tell of its efforts and speeds; nothing: only the harness at work can tell. */
export function traitsOf({ variants }: Group): Pick<OwnModel, "efforts" | "speeds"> {
	if (variants.length === 0) return {};
	const effortsAt = (speed: string) =>
		levelsOf(variants.filter((one) => one.speed === speed).map(({ effort }) => effort));
	return {
		efforts: effortsAt(""),
		speeds: SPEEDS.filter((id) => variants.some(({ speed }) => speed === id)).map((id) => {
			const one = variants.find(({ speed }) => speed === id)!;
			const normal = variants.find(({ speed, effort }) => speed === "" && effort === one.effort);
			const times = normal !== undefined && normal.price > 0 ? one.price / normal.price : 0;
			return { id, name: capital(id), about: "", times: Math.round(times * 10) / 10, efforts: effortsAt(id) };
		}),
	};
}
