// Which project stands inside which: Pi's own places, what the person says, and what stays in sight whatever happens.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { join, type Member } from "../joining.ts";
import { allIn, fullName, holdsMore, nest, placeNames, placesFor, type Shown, showIn, within } from "../nesting.ts";
import { Inside, Joined, Looks } from "../preferences.ts";
import { RemoteAnswer } from "../remote.ts";

const at = (id: string, name = id, parent?: string, machine: string | null = null): Member => ({
	id,
	name,
	parent,
	machine,
});
const show = (project: string, ...parents: string[]): Shown => ({ project, parents });
/** Every row with what is above it. */
const tree = (members: Member[], shown: Shown[] = []) => {
	const groups = join(members, []);
	const nested = nest(groups, shown);
	return groups.map(([first]) => fullName(nested, first!.id));
};

it("follows Pi's own places, and the person where Pi has none", () => {
	assert.deepEqual(tree([at("atlas"), at("maps", "maps", "atlas"), at("tides"), at("root-child", "docs", "pi")]), [
		"atlas",
		"docs",
		"atlas › maps",
		"tides",
	]);
	assert.deepEqual(tree([at("atlas"), at("maps", "maps", "atlas"), at("tides")], [show("tides", "atlas")]), [
		"atlas",
		"atlas › maps",
		"atlas › tides",
	]);
	// Pi's own place is never drawn as another.
	assert.deepEqual(tree([at("a"), at("b"), at("c", "c", "a")], [show("c", "b")]), ["a", "b", "a › c"]);
});

it("is inside where any machine's Pi has it so, and says which", () => {
	const members = [
		at("a", "Atlas"),
		at("m", "Maps"),
		at("a2", "Atlas", undefined, "mini"),
		at("m2", "Maps", "a2", "mini"),
	];
	const groups = join(members, []);
	assert.deepEqual(
		groups.map((group) => group.map(({ id }) => id).join()),
		["a,a2", "m,m2"],
	);
	assert.deepEqual(nest(groups, []).parentOf.get("m"), { key: "a", machine: "mini" });
});

it("never makes a circle, and loses no project to one", () => {
	assert.deepEqual(tree([at("a"), at("b")], [show("a", "b"), show("b", "a")]), ["b › a", "b"]);
	assert.deepEqual(tree([at("a")], [show("a", "a")]), ["a"]);
	// Two Pis that have it the other way round.
	const crossed = [at("a", "A", "b"), at("b", "B"), at("a2", "A", undefined, "x"), at("b2", "B", "a2", "x")];
	assert.deepEqual(tree(crossed), ["B › A", "B"]);
});

it("leaves a project in sight while its parent can't be found, and puts it back after", () => {
	const shown = [show("maps", "gone", "atlas")];
	assert.deepEqual(tree([at("maps")], shown), ["maps"]);
	assert.deepEqual(tree([at("maps"), at("atlas")], shown), ["atlas", "atlas › maps"]);
	assert.deepEqual(tree([at("maps", "maps", "archived")]), ["maps"]);
});

it("offers no place inside itself, nor deeper than three", () => {
	const nested = nest(join([at("a"), at("b", "b", "a"), at("c", "c", "b"), at("d"), at("e", "e", "d")], []), []);
	assert.deepEqual(placesFor(nested, "a"), []);
	assert.deepEqual(placesFor(nested, "d"), ["a"]);
	assert.deepEqual(placesFor(nested, "e"), ["a", "b", "d"]);
	assert.deepEqual(
		["a", "b", "c"].map((key) => holdsMore(nested, key)),
		[true, true, false],
	);
	assert.equal(placeNames(nested, "c"), "a › b");
	assert.equal(placeNames(nested, "a"), "");
});

it("keeps a joined project's place for each of its projects, and takes it back from all", () => {
	const kept = showIn([show("x", "y")], ["m", "m2"], ["a", "a2"]);
	assert.deepEqual(kept, [show("x", "y"), show("m", "a", "a2"), show("m2", "a", "a2")]);
	assert.deepEqual(showIn(kept, ["m", "m2"], []), [show("x", "y")]);
	assert.deepEqual(showIn(kept, ["m", "m2"], ["z"]).length, 3);
});

it("nests what one list has, each inside the nearest that is there", () => {
	const nested = nest(join([at("a"), at("b", "b", "a"), at("c", "c", "b"), at("d")], []), []);
	assert.deepEqual(
		[...within(nested, ["a", "c", "d"])],
		[
			["", ["a", "d"]],
			["a", ["c"]],
		],
	);
	assert.deepEqual([...within(nested, ["c", "d", "elsewhere"])], [["", ["c", "d", "elsewhere"]]]);
	assert.deepEqual(allIn(within(nested, ["a", "b", "c", "d"]), "a"), ["a", "b", "c"]);
});

it("keeps sub-projects of one name in two projects apart, and finds the same one elsewhere", () => {
	const groups = (members: Member[]) => join(members, []).map((group) => group.map(({ id }) => id).join());
	const two = [at("s", "Shop"), at("b", "Blog"), at("sw", "web", "s"), at("bw", "web", "b")];
	assert.deepEqual(groups(two), ["b", "s", "sw", "bw"]);
	assert.deepEqual(groups([...two, at("s2", "Shop", undefined, "x"), at("sw2", "web", "s2", "x")]), [
		"b",
		"s,s2",
		"sw,sw2",
		"bw",
	]);
	// Alone by name elsewhere it could be either.
	assert.deepEqual(groups([...two, at("w2", "web", undefined, "x")]), ["b", "s", "sw", "bw", "w2"]);
	assert.deepEqual(groups([at("p", "Atlas"), at("c", "Atlas", "p")]), ["p", "c"]);
	const repo = (member: Member) => ({ ...member, repo: "h/r" });
	assert.deepEqual(groups([at("s", "Shop"), repo(at("w", "web")), repo(at("sw", "web", "s"))]), ["s", "w", "sw"]);
});

it("opens what 0.5.0 kept, and is no change to it", () => {
	assert.equal(checkValue(Joined.schema, [{ project: "a", group: "" }]), undefined);
	assert.equal(checkValue(Looks.schema, [{ project: "a", icon: "icon:eco", color: "teal" }]), undefined);
	assert.deepEqual([Joined.version, Looks.version, Inside.version], [1, 1, 1]);
	assert.equal(checkValue(Inside.schema, showIn([], ["a"], ["b"])), undefined);
	// Another machine's Pi as it was last read, kept without its sub-projects.
	assert.equal(checkValue(RemoteAnswer, { sessions: [], projects: [{ id: "a", name: "A" }] }), undefined);
});
