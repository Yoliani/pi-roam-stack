// Which machine each project and session shows under, and that no session is ever dropped.
import assert from "node:assert/strict";
import { it } from "node:test";
import { groupByMachine, outside } from "../grouping.ts";

const at = new Map<string, string | null>([
	["loose", "mac"],
	["a1", "mac"],
	["a2", "vps"],
	["gone", "deleted-machine"],
	["none", null],
	["A", "mac"],
	["empty", "vps"],
]);
const session = (row: string, parent = "root") => ({ row, parent });
const sessions = [
	session("loose"),
	session("a1", "A"),
	session("a2", "A"),
	session("gone"),
	session("none", "A"),
	session("unknown"),
];
const result = groupByMachine({
	root: "root",
	machines: ["mac", "vps", "idle"],
	sessions,
	projects: ["A", "empty"],
	at,
});
const shape = result.groups.map(({ machine, places, loose }) => [
	machine,
	loose.map((s) => s.row),
	places.map((p) => [p.place, p.sessions.map((s) => s.row)]),
]);

it("splits a project by machine, keeps idle machines, and puts the rest under no machine", () => {
	assert.deepEqual(shape, [
		["mac", ["loose"], [["A", ["a1"]]]],
		[
			"vps",
			[],
			[
				["A", ["a2"]],
				["empty", []],
			],
		],
		["idle", [], []],
		[null, ["gone"], [["A", ["none"]]]],
	]);
});

it("shows every session once, or counts it as waiting", () => {
	const shown = result.groups.flatMap((g) => [...g.loose, ...g.places.flatMap((p) => p.sessions)]);
	assert.equal(new Set(shown).size, shown.length);
	assert.equal(shown.length + result.waiting, sessions.length);
	assert.equal(result.waiting, 1);
});

it("leaves out the sessions of the places given", () => {
	const sessions = [
		{ row: "chat", parent: "captain" },
		{ row: "mine", parent: "shop" },
	];
	assert.deepEqual(
		outside(sessions, new Set(["captain"])).map(({ row }) => row),
		["mine"],
	);
	assert.equal(outside(sessions, new Set()), sessions);
});
