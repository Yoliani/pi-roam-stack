import assert from "node:assert/strict";
import { it } from "node:test";
import { inOrder, type MachineAction } from "../machine-actions.ts";

const item = (id: string, order: number) =>
	({ id, order, title: {}, run: () => undefined }) as unknown as MachineAction;

it("puts every plugin's items in their order, each id once, the first kept", () => {
	const first = item("a", 2);
	assert.deepEqual(
		inOrder([
			[first, item("b", 3)],
			[item("c", 1), item("a", 0)],
		]).map(({ id }) => id),
		["c", "a", "b"],
	);
	assert.equal(inOrder([[first], [item("a", 0)]])[0], first);
	assert.deepEqual(inOrder([]), []);
});
