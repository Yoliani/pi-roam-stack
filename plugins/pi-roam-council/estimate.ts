// How many calls a question makes, and about what they cost. Rough on purpose: a token is taken as four characters, an
// answer as what is asked for, and thinking as what a level usually takes.

import type { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { Look, Setup } from "./contract.ts";

const ANSWER = 700;
const INSTRUCTIONS = 500;
const THINKING: Record<ThinkingLevel, number> = {
	off: 0,
	minimal: 300,
	low: 1_000,
	medium: 3_000,
	high: 7_000,
	xhigh: 12_000,
	max: 18_000,
};

export const callsOf = (members: number, rounds: number): number => members * rounds + 1;

export type Estimate = {
	readonly calls: number;
	/** In dollars, of the calls whose price is known. */
	readonly cost: number;
	/** The calls whose price isn't. */
	readonly unpriced: number;
};

/** `characters`: how long the question is, with what goes along. */
export function estimate(
	{ members, chair }: Pick<Setup, "members" | "chair">,
	looks: { readonly members: readonly Look[]; readonly chair: Look },
	rounds: number,
	characters: number,
): Estimate {
	const asked = INSTRUCTIONS + Math.ceil(characters / 4);
	let cost = 0;
	let unpriced = 0;
	const add = ({ price }: Look, thinking: ThinkingLevel, input: number, times: number) => {
		if (price === null) unpriced += times;
		else cost += (times * (input * price.input + (ANSWER + THINKING[thinking]) * price.output)) / 1_000_000;
	};
	const read = asked + members.length * ANSWER;
	for (const [at, { model }] of members.entries()) {
		const look = looks.members[at];
		if (look === undefined) continue;
		add(look, model.thinking, asked, 1);
		add(look, model.thinking, read, rounds - 1);
	}
	const thinking = chair.kind === "model" ? chair.model.thinking : members[chair.member]!.model.thinking;
	add(looks.chair, thinking, read, 1);
	return { calls: callsOf(members.length, rounds), cost, unpriced };
}
