// The looks of projects: whose a row takes, what stays when two are joined or put apart, and what typed text means.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { ICON_PATHS } from "../icon-paths.ts";
import { ICON_WORDS } from "../icon-words.ts";
import { beforeApart, drawnOf, iconOfText, lookOf, MOST, NO_LOOK, tintOf, withLook } from "../looks.ts";
import { Looks } from "../preferences.ts";

const ROCKET = { icon: "icon:rocket-launch", color: "teal" };
const LEAF = { icon: "icon:eco", color: "" };

it("gives a look to every project of a row, and takes it back from all", () => {
	const kept = withLook([{ project: "c", ...LEAF }], ["a", "b"], ROCKET);
	assert.deepEqual(kept, [
		{ project: "c", ...LEAF },
		{ project: "a", ...ROCKET },
		{ project: "b", ...ROCKET },
	]);
	assert.deepEqual(withLook(kept, ["a", "b"], NO_LOOK), [{ project: "c", ...LEAF }]);
});

it("shows the first project's look that has one, and each its own again once apart", () => {
	const kept = [
		{ project: "b", ...LEAF },
		{ project: "c", ...ROCKET },
	];
	assert.deepEqual(lookOf(kept, ["a", "b", "c"])?.icon, LEAF.icon);
	assert.equal(lookOf(kept, ["a"]), undefined);
	assert.equal(lookOf(kept, ["c"])?.icon, ROCKET.icon);
});

it("leaves the row's look with those that had none when one is put apart", () => {
	const kept = [{ project: "b", ...LEAF }];
	assert.deepEqual(
		["a", "b", "c"].map((project) => lookOf(beforeApart(kept, ["a", "b", "c"]), [project])?.icon),
		[LEAF.icon, LEAF.icon, LEAF.icon],
	);
	const both = [...kept, { project: "a", ...ROCKET }];
	assert.equal(beforeApart(both, ["a", "b"]), both, "each has its own already");
	assert.equal(beforeApart(kept, ["x", "y"]), kept, "no look, nothing to keep");
});

it("keeps the newest looks once there are too many", () => {
	const many = Array.from({ length: MOST }, (_, index) => ({ project: `p${index}`, ...LEAF }));
	const kept = withLook(many, ["new"], ROCKET);
	assert.equal(kept.length, MOST);
	assert.equal(kept.at(-1)?.project, "new");
	assert.equal(kept[0]?.project, "p1");
});

it("takes an emoji or one or two letters from what is typed", () => {
	for (const [typed, icon] of [
		["", ""],
		["  ", ""],
		["!?", ""],
		["a", "letters:a"],
		["Shop", "letters:Sh"],
		["42", "letters:42"],
		["ñu", "letters:ñu"],
		["日本語", "letters:日本"],
		["🌱", "emoji:🌱"],
		["AB🌱", "emoji:🌱"],
		["🌱🚀", "emoji:🚀"],
		["👩🏽‍🚀", "emoji:👩🏽‍🚀"],
		["🇪🇸", "emoji:🇪🇸"],
		["1️⃣", "emoji:1️⃣"],
	] as const)
		assert.equal(iconOfText(typed), icon, typed);
});

it("reads what it keeps, and keeps what a later version adds", () => {
	assert.deepEqual(drawnOf("icon:eco"), { kind: "icon", name: "eco" });
	assert.deepEqual(drawnOf("letters:AB"), { kind: "letters", text: "AB" });
	for (const icon of ["", "eco", "picture:1", "icon:"]) assert.equal(drawnOf(icon), undefined, icon);
	assert.equal(tintOf("teal"), "teal");
	assert.equal(tintOf("gold"), undefined);
	const later = [{ project: "a", icon: "picture:https://h.io/a.png", color: "gold" }];
	assert.equal(checkValue(Looks.schema, later), undefined);
	assert.deepEqual(withLook(later, ["b"], LEAF)[0], later[0]);
});

it("names every icon in both languages, each name once", () => {
	for (const words of [ICON_WORDS.en, ICON_WORDS.es]) {
		const names = Object.values(words).map((each) => each.split("|")[0]);
		assert.equal(new Set(names).size, names.length);
	}
	assert.deepEqual(Object.keys(ICON_WORDS.en), Object.keys(ICON_WORDS.es));
	for (const name of Object.keys(ICON_PATHS)) assert.ok(name in ICON_WORDS.en, name);
});
