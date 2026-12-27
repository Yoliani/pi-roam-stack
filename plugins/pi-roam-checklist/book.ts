// What a session keeps, and every change to it: plain data changed in place, inside one commit of the session's store.
// So an agent and a person who change it at once come one after the other, each on what the other left.

import type { PersonId } from "@earendil-works/pi-roam/v1";
import {
	type EditKind,
	type List,
	type Progress,
	STEPS_MAX,
	type Step,
	type StepState,
	type Told,
} from "./contract.ts";

/** What a person changed that the agent wasn't told yet. */
export type Edit = { person: PersonId; name: string; step: number; kind: EditKind; text: string };

/** `next`: the id of the next step. */
export type Book = { now: List | null; earlier: List[]; next: number; untold: Edit[] };

export type Person = { readonly person: PersonId; readonly name: string };

export type Change = {
	readonly id: number;
	readonly state?: StepState | undefined;
	readonly note?: string | undefined;
	readonly text?: string | undefined;
};

/** The finished lists a session keeps. */
const EARLIER_MAX = 5;

export const emptyBook = (): Book => ({ now: null, earlier: [], next: 1, untold: [] });

const isSettled = ({ state }: Step) => state === "done" || state === "skipped";
export const isOver = (list: List) => list.ended || list.steps.every(isSettled);

export function progressOf(list: List): Progress {
	return {
		done: list.steps.filter(({ state }) => state === "done").length,
		total: list.steps.filter(({ state }) => state !== "skipped").length,
		step: list.steps.find(({ state }) => state === "doing")?.text ?? "",
		isOver: isOver(list),
	};
}

// The agent's changes.

export type Placed = {
	readonly ids: readonly number[];
	/** Steps people added to the list before and nobody finished: they came along. */
	readonly kept: readonly Step[];
	/** How the list before stood, when it was put away unfinished. */
	readonly left: Progress | undefined;
};

/** Starts a list, or with `after` adds to the one there. Refuses past `STEPS_MAX` with an `Error`. */
export function place(book: Book, texts: readonly string[], after: number | undefined, at: number): Placed {
	const list = book.now;
	const made = texts.map((text): Step => ({ id: book.next++, text, state: "todo", note: "", by: "agent" }));
	const ids = made.map(({ id }) => id);
	if (after !== undefined && list !== null && !list.ended) {
		if (list.steps.length + made.length > STEPS_MAX) throw new Error(`a list holds ${STEPS_MAX} steps at most`);
		list.steps.splice(indexAfter(list, after), 0, ...made);
		return { ids, kept: [], left: undefined };
	}
	const isLeft = list !== null && !isOver(list);
	const kept = isLeft ? list.steps.filter((step) => step.by === "person" && !isSettled(step)).map(copied) : [];
	if (made.length + kept.length > STEPS_MAX) throw new Error(`a list holds ${STEPS_MAX} steps at most`);
	const left = isLeft ? progressOf(list) : undefined;
	if (list !== null) {
		const steps = list.steps.filter(({ id }) => !kept.some((step) => step.id === id)).map(copied);
		if (steps.length > 0) book.earlier.unshift({ startedAt: list.startedAt, ended: list.ended, steps });
		if (book.earlier.length > EARLIER_MAX) book.earlier.splice(EARLIER_MAX);
	}
	// Work starts with the first: that saves the agent a call.
	if (made[0] !== undefined) made[0].state = "doing";
	book.now = { startedAt: at, ended: false, steps: [...made, ...kept] };
	return { ids, kept, left };
}

/** Changes steps by their ids. Answers what was left as it is, and why. */
export function change(book: Book, changes: readonly Change[]): string[] {
	const refused: string[] = [];
	for (const { id, state, note, text } of changes) {
		const step = book.now?.steps.find((each) => each.id === id);
		if (step === undefined) {
			refused.push(`No step ${id} here: a person removed it, or it is from an earlier list.`);
			continue;
		}
		const untold = (...kinds: EditKind[]) =>
			book.untold.some((edit) => edit.step === id && kinds.includes(edit.kind));
		if (text !== undefined) {
			if (untold("reworded")) refused.push(`Step ${id} keeps its words: a person just wrote "${step.text}".`);
			else step.text = text;
		}
		if (state === undefined) {
			if (note !== undefined) step.note = note;
			continue;
		}
		if (state !== step.state && untold("ticked", "unticked")) {
			refused.push(`Step ${id} stays "${step.state}": a person just set that.`);
			continue;
		}
		const reason = note ?? (state === step.state ? step.note : "");
		if ((state === "skipped" || state === "blocked") && reason === "") {
			refused.push(`Step ${id} is not "${state}" yet: say why in \`note\`.`);
			continue;
		}
		step.state = state;
		step.note = reason;
	}
	return refused;
}

// A person's changes. Each is kept for the agent; those that cancel each other out are not.

export function addStep(book: Book, by: Person, text: string, after: number): boolean {
	const list = book.now;
	if (list === null || list.steps.length >= STEPS_MAX) return false;
	const id = book.next++;
	list.steps.splice(indexAfter(list, after), 0, { id, text, state: "todo", note: "", by: "person" });
	list.ended = false;
	keep(book, by, id, "added", text);
	return true;
}

export function rewordStep(book: Book, by: Person, id: number, text: string): boolean {
	const step = book.now?.steps.find((each) => each.id === id);
	if (step === undefined) return false;
	if (step.text === text) return true;
	step.text = text;
	const added = book.untold.find((edit) => edit.step === id && edit.kind === "added");
	if (added === undefined) keep(book, by, id, "reworded", text);
	else added.text = text;
	return true;
}

export function tickStep(book: Book, by: Person, id: number, isDone: boolean): boolean {
	const step = book.now?.steps.find((each) => each.id === id);
	if (step === undefined) return false;
	if ((step.state === "done") === isDone) return true;
	step.state = isDone ? "done" : "todo";
	step.note = "";
	const other = isDone ? "unticked" : "ticked";
	// Ticked and unticked again before the agent knew: nothing to tell.
	if (!drop(book, id, other)) keep(book, by, id, isDone ? "ticked" : "unticked", step.text);
	return true;
}

export function moveStep(book: Book, by: Person, id: number, after: number): boolean {
	const list = book.now;
	const from = list?.steps.findIndex((each) => each.id === id) ?? -1;
	if (list === null || from < 0) return false;
	const [step] = list.steps.splice(from, 1);
	const to = indexAfter(list, after);
	list.steps.splice(to, 0, copied(step!));
	if (to === from) return true;
	drop(book, id, "moved");
	if (!book.untold.some((edit) => edit.step === id && edit.kind === "added")) keep(book, by, id, "moved", step!.text);
	return true;
}

export function removeStep(book: Book, by: Person, id: number): boolean {
	const list = book.now;
	const at = list?.steps.findIndex((each) => each.id === id) ?? -1;
	if (list === null || at < 0) return false;
	const [step] = list.steps.splice(at, 1);
	const text = step!.text;
	const isNews = !book.untold.some((edit) => edit.step === id && edit.kind === "added");
	book.untold = book.untold.filter((edit) => edit.step !== id);
	if (isNews) keep(book, by, id, "removed", text);
	if (list.steps.length === 0) book.now = null;
	return true;
}

export function endList(book: Book, by: Person): boolean {
	const list = book.now;
	if (list === null || isOver(list)) return false;
	list.ended = true;
	keep(book, by, 0, "ended", "");
	return true;
}

function keep(book: Book, { person, name }: Person, step: number, kind: EditKind, text: string): void {
	drop(book, step, kind);
	book.untold.push({ person, name, step, kind, text });
}

/** Takes what is kept of `step` and `kind` out again. */
function drop(book: Book, step: number, kind: EditKind): boolean {
	const at = book.untold.findIndex((edit) => edit.step === step && edit.kind === kind);
	if (at >= 0) book.untold.splice(at, 1);
	return at >= 0;
}

/** Takes out the changes of the person who has waited longest. */
export function takeUntold(book: Book): { readonly told: Told; readonly text: string } | undefined {
	const [first] = book.untold;
	if (first === undefined) return undefined;
	const { person, name } = first;
	const edits = book.untold.filter((edit) => edit.person === person).map((edit) => ({ ...edit }));
	const text = `I changed the checklist: ${edits.map((edit) => wordsFor(edit, book.now)).join("; ")}. No answer needed.`;
	book.untold = book.untold.filter((edit) => edit.person !== person);
	return { told: { person, name, edits: edits.map(({ kind, text }) => ({ kind, text })) }, text };
}

/** One change in the person's words, as the agent reads it. */
function wordsFor({ kind, step, text }: Edit, list: List | null): string {
	const at = list?.steps.findIndex(({ id }) => id === step) ?? -1;
	const place = at < 0 ? "" : at === 0 ? " at the start" : ` after ${list!.steps[at - 1]!.id}`;
	const named = `${step} ${JSON.stringify(text)}`;
	switch (kind) {
		case "added":
			return `added ${named}${place}`;
		case "reworded":
			return `reworded ${step} to ${JSON.stringify(text)}`;
		case "ticked":
			return `ticked off ${named}`;
		case "unticked":
			return `set ${named} back to do`;
		case "moved":
			return `moved ${named}${place}`;
		case "removed":
			return `removed ${named}`;
		case "ended":
			return "closed the list, what is left on it isn't wanted";
	}
}

/** The list as the agent reads it. */
export function listText(list: List): string {
	const { done, total } = progressOf(list);
	const lines = list.steps.map(({ id, state, text, note }) => `${id} ${state}: ${text}${note && ` (${note})`}`);
	return [`${done} of ${total} done`, ...lines].join("\n");
}

function indexAfter(list: List, after: number): number {
	if (after === 0) return 0;
	const at = list.steps.findIndex(({ id }) => id === after);
	return at < 0 ? list.steps.length : at + 1;
}

/** A copy: what a commit hands out can't be put back in another place. */
const copied = ({ id, text, state, note, by }: Step): Step => ({ id, text, state, note, by });
