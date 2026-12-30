// The person's groups of captains, as data: what they make of the list, and what each change makes of them.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type CaptainGroup,
	groupName,
	inGroups,
	movedGroup,
	putIn,
	putInNew,
	renamed,
	sameName,
	withoutGroup,
} from "../groups.ts";
import { AWAY_MAX } from "../order.ts";

const ids = (text: string) => text.split(" ").filter(Boolean) as WorkspaceId[];
const id = (text: string) => text as WorkspaceId;
/** "Work: a b" as a group whose id is its name in small letters. */
const groups = (...texts: string[]): CaptainGroup[] =>
	texts.map((text) => {
		const [name, captains] = text.split(":");
		return { id: name!.toLowerCase(), name: name!, captains: ids(captains!) };
	});
const told = (all: readonly CaptainGroup[]) => all.map(({ name, captains }) => `${name}: ${captains.join(" ")}`);
const parts = (names: string, all: readonly CaptainGroup[]) =>
	inGroups(
		ids(names).map((row) => ({ row })),
		all,
	).map(({ group, rows }) => `${group?.name ?? "-"}: ${rows.map(({ row }) => row).join(" ")}`);

it("shows the groups in their order, each in the list's order, and who is in none last", () => {
	assert.deepEqual(parts("a b c", []), ["-: a b c"]);
	assert.deepEqual(parts("c a b d", groups("Work: a c", "Home: d")), ["Work: c a", "Home: d", "-: b"]);
	assert.deepEqual(parts("a b", groups("Work: b a")), ["Work: a b"], "nobody left: no part for those in none");
	assert.deepEqual(parts("a b", groups("Work: gone")), ["-: a b"], "a group with nobody listed isn't shown");
	assert.deepEqual(parts("a", groups("Work: a", "Home: a")), ["Work: a"], "in two, it stands in the first alone");
	assert.deepEqual(parts("", groups("Work: a")), []);
});

it("puts a captain in a group, another or none, and lets a group go with its last captain", () => {
	const all = groups("Work: a b", "Home: c");
	assert.deepEqual(told(putIn(all, ids("a b c d"), id("d"), "home")), ["Work: a b", "Home: c d"]);
	assert.deepEqual(told(putIn(all, ids("a b c d"), id("a"), "home")), ["Work: b", "Home: c a"]);
	assert.deepEqual(told(putIn(all, ids("a b c d"), id("c"), null)), ["Work: a b"]);
	assert.deepEqual(told(putIn(all, ids("a b c d"), id("a"), "gone")), ["Work: a b", "Home: c"]);
	assert.deepEqual(told(all), ["Work: a b", "Home: c"], "what was given stays as it was");
	// An archived one keeps its group, also as the only one in it.
	assert.deepEqual(told(putIn(groups("Work: a away"), ids("a"), id("a"), null)), ["Work: away"]);
});

it("makes a group last, or fills the one that has the name already", () => {
	const all = groups("Work: a");
	const made = (name: string) => told(putInNew(all, ids("a b"), id("b"), { id: "new", name }));
	assert.deepEqual(made("Home"), ["Work: a", "Home: b"]);
	assert.deepEqual(made("WORK"), ["Work: a b"]);
});

it("names a group anew, and takes in one of that name the person can't see", () => {
	assert.deepEqual(told(renamed(groups("Work: a", "Home: b"), "work", "Office")), ["Office: a", "Home: b"]);
	assert.deepEqual(told(renamed(groups("Work: a", "Home: away"), "work", "home")), ["home: a away"]);
	assert.deepEqual(told(renamed(groups("Work: a"), "gone", "Office")), ["Work: a"]);
});

it("removes a group alone, and moves one past the next that shows", () => {
	const all = groups("Work: a", "Hidden: away", "Home: b", "Club: c");
	const visible = ["work", "home", "club"];
	const names = (next: CaptainGroup[]) => next.map(({ name }) => name).join(" ");
	assert.equal(names(withoutGroup(all, "home")), "Work Hidden Club");
	assert.equal(names(movedGroup(all, visible, "work", 1)), "Hidden Home Work Club");
	assert.equal(names(movedGroup(all, visible, "home", -1)), "Home Work Hidden Club");
	assert.equal(names(movedGroup(all, visible, "club", 1)), "Work Hidden Home Club", "already last");
	assert.equal(names(movedGroup(all, visible, "gone", 1)), "Work Hidden Home Club");
});

it("keeps at most so many captains that aren't there, the newest", () => {
	const away = Array.from({ length: AWAY_MAX + 5 }, (_, at) => `away-${String(at).padStart(4, "0")}`);
	const next = putIn(
		groups(`Old: ${away.slice(0, 5).join(" ")}`, `Work: ${away.slice(5).join(" ")} a`),
		ids("a b"),
		id("b"),
		"work",
	);
	assert.deepEqual(told(next), [`Work: ${away.slice(5).join(" ")} a b`]);
});

it("reads a name as people see it", () => {
	assert.equal(groupName("  Side \n  projects "), "Side projects");
	assert.equal(groupName(" \u200b\u00a0 "), "");
	assert.equal(groupName("🧭"), "🧭");
	assert.ok(sameName("Café ", "cafe\u0301"));
	assert.ok(!sameName("Work", "Works"));
});
