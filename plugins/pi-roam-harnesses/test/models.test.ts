// The harnesses' own lists as they print them, read into models with their efforts and speeds, and back to the exact id.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { it } from "node:test";
import { modelsOf } from "../engine/contract.ts";
import { fromV1 } from "../engine/known-old.ts";
import { READ } from "../engine/lists.ts";
import { groupsOf, type OwnModel, variantFor } from "../engine/models.ts";
import { learned, UNKNOWN } from "../engine/now.ts";
import { HARNESS_IDS, type HarnessId } from "../harnesses.ts";

const printed = (harness: HarnessId) =>
	execFileSync(process.execPath, [join(import.meta.dirname, "fake-list.mjs"), harness], { encoding: "utf8" });
const read = (harness: HarnessId) => READ[harness](printed(harness));
/** A model as one line: its id, name, efforts, the one it starts with, and its speeds. */
const line = ({ id, name, efforts = [], first, speeds = [] }: OwnModel) =>
	[
		id,
		name,
		efforts.join(" "),
		first ?? "",
		speeds.map((one) => [one.id, one.about || one.times, one.efforts.join(" ")].join(" ")).join(),
	].join(" | ");

it("reads each harness's list: models, efforts by Pi's names, and speeds with what they cost", () => {
	assert.deepEqual(read("claude-code").map(line), [
		"big | Big 5 | low medium high max |  | ",
		"quick | Quick 5 | low medium high max |  | fast 0 low medium high max",
		"small | Small 4 |  |  | ",
	]);
	// Hidden ones aren't offered, nor efforts Pi has no name for.
	assert.deepEqual(read("codex").map(line), [
		"big | Big-6 | low medium high | low | fast 2x speed, increased usage low medium high",
		"small | Small-6 |  |  | ",
	]);
	assert.deepEqual(read("opencode").map(line), [
		"maker/big | maker / Big | off low high |  | ",
		"maker/group/thinker | maker / Thinker | off |  | ",
	]);
	assert.deepEqual(READ.opencode("maker/big\nmaker/group/thinker\nTip: none\n").map(line), [
		"maker/big | maker/big |  |  | ",
		"maker/group/thinker | maker/group/thinker |  |  | ",
	]);
	assert.equal(READ.opencode("maker/big\n")[0]?.efforts, undefined, "not told is not none");
	assert.deepEqual(read("antigravity").map(line), [
		"star-4 | Star 4 | low medium high |  | ",
		"conductor | Conductor (Star) |  |  | ",
	]);
	assert.deepEqual(read("devin").map(line), [
		"gpt-9 | GPT-9 | off low high |  | fast 2 high",
		"swe-2-flash-medium | SWE-2 Flash Medium |  |  | ",
		"swe-1-6-slow | SWE-1.6 Slow |  |  | ",
		"fusion-gpt-9-sidekick-small-1-medium | Fusion (GPT-9 + Small 1 Medium) | low high |  | ",
	]);
});

it("offers of Devin's list what the plan has, where the list tells it", () => {
	const variant = (model_uid: string, label: string, more = {}) => ({ model_uid, label, cost_summary: "", ...more });
	const printedWith = (more: object) =>
		JSON.stringify({
			families: [
				{ variants: [variant("swe-2-low", "SWE-2 Low"), variant("swe-2-high", "SWE-2 High")] },
				{ variants: [variant("swe-1", "SWE-1", more)] },
			],
		});
	assert.deepEqual(
		READ.devin(printedWith({ cost_tier: "Low cost" })).map(({ id }) => id),
		["swe-1"],
	);
	assert.deepEqual(
		READ.devin(printedWith({ max_context_tokens: 5 })).map(({ id }) => id),
		["swe-1"],
	);
	assert.deepEqual(
		READ.devin(printedWith({})).map(({ id }) => id),
		["swe-2", "swe-1"],
		"no word of it: all",
	);
});

it("lists only what a session offered, once one told it, until the list or a session says otherwise", () => {
	const model = (id: string) => ({ id, name: id, window: 0, seen: 0 });
	const step = (before: typeof UNKNOWN, ids: string[], more: Partial<Parameters<typeof learned>[2]>) =>
		learned(
			before,
			{ ...UNKNOWN, models: ids.map(model) },
			{ machine: "one", isList: true, at: 40 * 86_400_000, ...more },
		);
	const ids = ({ models }: typeof UNKNOWN) => models.map(({ id }) => id);
	const listed = step(UNKNOWN, ["a", "b", "c"], { holds: "more" });
	assert.equal(listed.machines[0]?.mayHoldMore, true);
	const told = step(listed, ["b"], { isList: false });
	assert.deepEqual(
		[ids(told), told.machines[0]?.lacks, told.machines[0]?.mayHoldMore],
		[["b"], ["a", "c"], undefined],
	);
	// The same list again brings none of them back; a new model comes.
	assert.deepEqual(ids(step(told, ["a", "b", "c", "d"], { holds: "more" })), ["b", "d"]);
	assert.deepEqual(ids(step(told, ["a", "b"], { holds: "sure" })), ["b", "a"].sort());
	assert.deepEqual(ids(step(told, ["a", "b"], { isList: false })), ["a", "b"]);
	// Another machine's own stay.
	assert.deepEqual(ids(step(step(UNKNOWN, ["a"], { machine: "two" }), ["b"], { isList: false })), ["b", "a"]);
});

it("keeps nothing of an account that a list comes with", () => {
	for (const harness of HARNESS_IDS) assert.doesNotMatch(JSON.stringify(read(harness)), /nobody|example\.com|made up/);
});

it("finds the exact id for a model, an effort and a speed, and never one that isn't listed", () => {
	const listed = ["none", "low", "high"]
		.map((effort) => ({ value: `gpt-9-${effort}`, name: `GPT-9 ${effort === "none" ? "No" : effort} Thinking` }))
		.concat([{ value: "gpt-9-high-priority", name: "GPT-9 High Thinking Fast" }]);
	const id = (...args: [Parameters<typeof variantFor>[3], string]) =>
		variantFor("devin", listed, "gpt-9", ...args)?.id;
	assert.equal(id("low", ""), "gpt-9-low");
	assert.equal(id("off", ""), "gpt-9-none");
	assert.equal(id("medium", ""), "gpt-9-high", "the next one up");
	assert.equal(id("max", ""), "gpt-9-high", "else the highest");
	assert.equal(id("low", "fast"), "gpt-9-high-priority", "the only one that is fast");
	assert.equal(id("low", "ultrafast"), "gpt-9-low", "a speed it hasn't is its normal one");
	assert.equal(variantFor("devin", listed, "other", "low", ""), undefined);
	assert.equal(variantFor("codex", listed, "gpt-9", "low", ""), undefined, "only where ids name them");
});

it("joins only what is clearly one model", () => {
	const names = (...listed: [string, string][]) =>
		groupsOf(
			"devin",
			listed.map(([value, name]) => ({ value, name })),
		).map(({ id, name, variants }) => `${id} | ${name} | ${variants.length}`);
	// "Lightning" and "Flash" are part of a name; "1M" too, wherever it stands.
	assert.deepEqual(names(["n-3-lightning-high", "N 3 Lightning High"], ["n-3-lightning-none", "N 3 Lightning None"]), [
		"n-3-lightning | N 3 Lightning | 2",
	]);
	assert.deepEqual(
		names(
			["g-5-high", "G-5 High"],
			["g-5-low", "G-5 Low"],
			["g-5-high-1m", "G-5 High 1M"],
			["g-5-low-1m", "G-5 Low 1M"],
		),
		["g-5 | G-5 | 2", "g-5-1m | G-5 1M | 2"],
	);
	assert.deepEqual(names(["s-4", "S 4"], ["s-4-thinking", "S 4 Thinking"]), [
		"s-4 | S 4 | 0",
		"s-4-thinking | S 4 Thinking | 0",
	]);
	// Only there fast: no choice, so its name says it.
	assert.deepEqual(
		names(
			["pair-a-low-fast-sidekick-b-high-fast", "Pair (A Low Fast + B High Fast)"],
			["pair-a-high-fast-sidekick-b-high-fast", "Pair (A High Fast + B High Fast)"],
		),
		["pair-a-sidekick-b-high-fast | Pair (A Fast + B High Fast) | 2"],
	);
	assert.deepEqual(
		names(
			["pair-c-low-fast-sidekick-b-high-fast", "Pair (C Low + B High Fast)"],
			["pair-c-high-fast-sidekick-b-high-fast", "Pair (C High + B High Fast)"],
		),
		["pair-c-fast-sidekick-b-high-fast | Pair (C + B High Fast) | 2"],
	);
	// Two that would be the same choice stay two.
	assert.equal(names(["m-high", "M High"], ["m-high-fast", "M High"]).length, 2);
});

it("lets what a harness told at work count more than its list, and keeps each machine's own", () => {
	const at = 40 * 86_400_000;
	const list = (machine: string, models: OwnModel[]) => (before: typeof UNKNOWN) =>
		learned(before, { ...UNKNOWN, models }, { machine, isList: true, at });
	const listed = list("one", read("codex"))(UNKNOWN);
	assert.deepEqual(listed.machines, [{ machine: "one", at, models: ["big", "small"], lacks: [] }]);
	const big = {
		id: "big",
		name: "6 Big",
		window: 200_000,
		seen: 0,
		efforts: ["low" as const],
		speeds: [],
		isUsed: true,
	};
	const worked = learned(listed, { ...UNKNOWN, models: [big] }, { machine: "one", isList: false, at });
	assert.equal(worked.machines[0]?.at, at, "its list is as old as it was");
	assert.equal(line(worked.models[0]!), "big | Big-6 | low | low | ");
	const again = list("two", read("codex"))(worked);
	assert.equal(line(again.models[0]!), "big | Big-6 | low | low | ", "a list doesn't undo it");
	assert.deepEqual(
		again.machines.map(({ machine, models }) => [machine, models]),
		[
			["one", ["big"]],
			["two", ["big", "small"]],
		],
	);
	// The same list again changes nothing but its age.
	const later = learned(again, { ...UNKNOWN, models: read("codex") }, { machine: "two", isList: true, at: at + 5 });
	assert.deepEqual(later.models, again.models);
});

it("reads what 0.7.0 kept: one model of its efforts, and every choice of then still there", () => {
	const seen = 20_000 * 86_400_000;
	const one = (id: string, name: string, more = {}) => ({ id, name, window: 0, seen, ...more });
	const { known } = fromV1({
		known: {
			codex: {
				window: 5,
				models: [one("big", "BIG", { efforts: ["low", "high"], window: 9 }), one("small", "SMALL")],
			},
			devin: {
				window: 0,
				models: [
					one("gpt-9-low", "GPT-9 Low Thinking"),
					one("gpt-9-high", "GPT-9 High Thinking", { efforts: [], window: 7 }),
					one("swe-1-6-slow", "SWE-1.6 Slow"),
				],
			},
		},
	});
	assert.deepEqual(known.codex, {
		...UNKNOWN,
		window: 5,
		models: [one("big", "BIG", { efforts: ["low", "high"], window: 9, isUsed: true }), one("small", "SMALL")],
	});
	const rows = modelsOf({ levels: [], atOnce: 0, leads: true }, known).filter(({ model }) =>
		model.startsWith("devin/"),
	);
	assert.deepEqual(
		rows.map(({ model, thinkingLevels }) => [String(model), thinkingLevels.join(" ")]),
		[
			["devin/gpt-9", "low high"],
			["devin/swe-1-6-slow", "off"],
			["devin/gpt-9-low", "off"],
			["devin/gpt-9-high", "off"],
		],
	);
});
