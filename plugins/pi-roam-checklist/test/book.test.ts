// The rules of the list, as plain functions: what an agent and people may change, and what is told of it.
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import {
	addStep,
	type Book,
	change,
	emptyBook,
	endList,
	listText,
	moveStep,
	place,
	progressOf,
	removeStep,
	rewordStep,
	takeUntold,
	tickStep,
} from "../book.ts";

const ANA = { person: "ana" as PersonId, name: "Ana" };
const LEO = { person: "leo" as PersonId, name: "Leo" };
let book: Book;
beforeEach(() => {
	book = emptyBook();
	place(book, ["Read", "Fix", "Test"], undefined, 1);
});
const shown = () => book.now?.steps.map(({ id, text, state }) => `${id} ${text} ${state}`);
const told = () => takeUntold(book)?.text;

it("starts with its first step, and changes one step by its id alone", () => {
	assert.deepEqual(shown(), ["1 Read doing", "2 Fix todo", "3 Test todo"]);
	assert.deepEqual(
		change(book, [
			{ id: 1, state: "done", note: "3 files" },
			{ id: 2, state: "doing" },
		]),
		[],
	);
	assert.equal(listText(book.now!), "1 of 3 done\n1 done: Read (3 files)\n2 doing: Fix\n3 todo: Test");
});

it("keeps two steps of the same words apart", () => {
	place(book, ["Test", "Test"], 3, 1);
	change(book, [{ id: 5, state: "done" }]);
	assert.deepEqual(shown()!.slice(2), ["3 Test todo", "4 Test todo", "5 Test done"]);
});

it("asks for a reason to skip or block, and counts what is skipped out", () => {
	assert.match(change(book, [{ id: 2, state: "skipped" }])[0]!, /say why/);
	assert.deepEqual(change(book, [{ id: 2, state: "skipped", note: "not needed" }]), []);
	assert.deepEqual(progressOf(book.now!), { done: 0, total: 2, step: "Read", isOver: false });
	change(book, [{ id: 3, state: "blocked", note: "no network" }]);
	change(book, [{ id: 3, state: "doing" }]);
	assert.equal(book.now!.steps[2]!.note, "", "an old reason goes with its state");
});

it("starts a fresh list, keeps five of those before, and never uses an id twice", () => {
	for (let turn = 0; turn < 7; turn++) {
		change(
			book,
			book.now!.steps.map(({ id }) => ({ id, state: "done" as const })),
		);
		assert.equal(place(book, [`Job ${turn}`], undefined, 2).left, undefined);
	}
	assert.deepEqual(shown(), ["10 Job 6 doing"]);
	assert.deepEqual(
		book.earlier.map(({ steps }) => steps[0]!.text),
		["Job 5", "Job 4", "Job 3", "Job 2", "Job 1"],
	);
	assert.match(change(book, [{ id: 1, state: "done" }])[0]!, /^No step 1 here/);
});

it("takes a person's open steps along when the agent starts another list, and says how the last one stood", () => {
	addStep(book, ANA, "Tell Leo", 3);
	const { ids, kept, left } = place(book, ["Other work"], undefined, 2);
	assert.deepEqual([ids, kept.map(({ text }) => text), left?.done], [[5], ["Tell Leo"], 0]);
	assert.deepEqual(shown(), ["5 Other work doing", "4 Tell Leo todo"]);
	assert.deepEqual(
		book.earlier[0]!.steps.map(({ text }) => text),
		["Read", "Fix", "Test"],
	);
});

it("lets a person's change stand where the agent didn't know of it, and takes the rest of the agent's", () => {
	tickStep(book, ANA, 2, true);
	rewordStep(book, ANA, 3, "Test on Linux");
	removeStep(book, ANA, 1);
	const refused = change(book, [
		{ id: 1, state: "done" },
		{ id: 2, state: "doing" },
		{ id: 3, state: "doing", text: "Run tests", note: "" },
	]);
	assert.deepEqual(shown(), ["2 Fix done", "3 Test on Linux doing"]);
	assert.equal(refused.length, 3);
	takeUntold(book);
	assert.deepEqual(change(book, [{ id: 2, state: "doing" }]), [], "once it knows, it may");
});

it("tells each person's changes in their words, and nothing of what they took back", () => {
	addStep(book, ANA, "Oops", 0);
	removeStep(book, ANA, 4);
	tickStep(book, ANA, 2, true);
	tickStep(book, ANA, 2, false);
	assert.equal(told(), undefined);
	addStep(book, ANA, "Notes", 1);
	rewordStep(book, ANA, 5, 'Write "notes"');
	moveStep(book, ANA, 3, 0);
	tickStep(book, LEO, 1, true);
	assert.equal(
		told(),
		'I changed the checklist: added 5 "Write \\"notes\\"" after 1; moved 3 "Test" at the start. No answer needed.',
	);
	assert.equal(told(), 'I changed the checklist: ticked off 1 "Read". No answer needed.');
	assert.equal(told(), undefined);
});

it("closes a list with steps left, and opens it again with a new step", () => {
	assert.equal(endList(book, ANA), true);
	assert.equal(progressOf(book.now!).isOver, true);
	assert.equal(endList(book, ANA), false);
	addStep(book, ANA, "One more", 3);
	assert.equal(progressOf(book.now!).isOver, false);
	for (const { id } of [...book.now!.steps]) removeStep(book, ANA, id);
	assert.equal(book.now, null);
});

it("holds fifty steps", () => {
	place(book, Array(47).fill("x"), 3, 1);
	assert.throws(() => place(book, ["y"], 3, 1), /50 steps at most/);
	assert.equal(addStep(book, ANA, "y", 0), false);
});
