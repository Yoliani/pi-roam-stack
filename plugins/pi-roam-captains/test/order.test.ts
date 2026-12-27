// The person's own order of the captains, as a list: what it makes of the captains there are, and what a move makes of it.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AWAY_MAX, inOrder, moved } from "../order.ts";

const ids = (text: string) => text.split(" ").filter(Boolean) as WorkspaceId[];
const listed = (names: string, order: string) =>
	inOrder(
		ids(names).map((row) => ({ row })),
		ids(order),
	)
		.map(({ row }) => row)
		.join(" ");

it("leaves the list as it comes until there is an order, and puts who is new last, the oldest first", () => {
	assert.equal(listed("c a b", ""), "c a b");
	assert.equal(listed("a b c", "c a b"), "c a b");
	assert.equal(listed("e a d b", "b a"), "b a d e");
	assert.equal(listed("a b", "b gone a"), "b a");
});

it("moves a captain before another or to the end, and names every captain listed", () => {
	const to = (order: string, shown: string, id: string, before: string | null) =>
		moved(ids(order), ids(shown), id as WorkspaceId, before as WorkspaceId | null).join(" ");
	assert.equal(to("", "a b c", "c", "a"), "c a b");
	assert.equal(to("", "a b c", "a", null), "b c a");
	assert.equal(to("b a", "b a new", "new", "a"), "b new a");
	// One that is archived keeps its place, also at an end.
	assert.equal(to("x a y b", "a b", "b", "a"), "x b a y");
	// The one it was to stand before has gone meanwhile.
	assert.equal(to("a b c", "a b c", "a", "gone"), "b c a");
});

it("keeps the places of at most so many captains that aren't there, the newest", () => {
	const away = Array.from({ length: AWAY_MAX + 20 }, (_, at) => `away-${String(at).padStart(4, "0")}`);
	const next = moved([...away, "a", "b"] as WorkspaceId[], ids("a b"), ids("b")[0]!, ids("a")[0]!);
	assert.deepEqual(next, [...away.slice(20), "b", "a"]);
});
