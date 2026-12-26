// Where a selection lies in the messages of a transcript, and back: where a passage is on the page now.
//
// Pi has no public way to add something to a message or to ask which one a place on the page is in. So this plugin reads
// the attributes Pi's transcript marks its rows with, here and in `readable.ts`, `marks.ts` and `selection.tsx`. If a Pi
// update renames one, Comment no longer shows and nothing is marked, while comments already made stay and are sent.

import { shortened } from "./agent-text.ts";
import { type Author, EDGE, LIMITS, type Passage } from "./contract.ts";
import { partOf, readable, wordsOf } from "./readable.ts";

/** A row that shows a committed entry. A message still being written has another anchor, as it has no id yet. */
const ROW = '[data-row-key][data-scroll-anchor^="entry:"]';
const MESSAGE = "[data-transcript-user], [data-transcript-answer], [data-transcript-entry]";

export const rowSelector = (entry: number) => `[data-row-key][data-scroll-anchor="entry:${entry}"]`;

/** The part of the page that shows the transcript of `conversation` around `place` (its message box), or above it. */
export function viewAround(place: Element, conversation: string): Element | undefined {
	const transcript = transcriptSelector(conversation);
	for (let view = place.parentElement; view !== null; view = view.parentElement)
		if (view.querySelector(transcript) !== null) return view;
	return undefined;
}

export const transcriptSelector = (conversation: string) => `[data-transcript="${CSS.escape(conversation)}"]`;

const entryOf = (row: Element) => Number(row.getAttribute("data-scroll-anchor")?.slice("entry:".length));

function authorOf(row: Element): Author {
	if (row.querySelector("[data-transcript-answer]") !== null) return { kind: "agent" };
	const said = row.querySelector("[data-transcript-user]");
	if (said?.getAttribute("data-transcript-user") === "own") return { kind: "me" };
	const name = said?.querySelector("[data-transcript-sender]")?.textContent?.trim() ?? "";
	return { kind: "other", name: name.slice(0, 200) };
}

/**
 * The passages `range` selects in `transcript`, one for each message it reaches into; what lies between them (the
 * agent's steps, a drawing) is no message and is left out. None for a range that starts or ends outside.
 */
export function passagesIn(transcript: Element, range: Range): Passage[] {
	if (range.collapsed || !transcript.contains(range.commonAncestorContainer)) return [];
	const passages: Passage[] = [];
	for (const row of transcript.querySelectorAll(ROW)) {
		if (!range.intersectsNode(row) || row.querySelector(MESSAGE) === null) continue;
		const passage = passageIn(row, range);
		if (passage !== undefined) passages.push(passage);
	}
	return passages.length > LIMITS.passages ? [] : passages;
}

function passageIn(row: Element, range: Range): Passage | undefined {
	const quote = shortened(readable(row, range), LIMITS.quote);
	if (quote === "") return undefined;
	let text = "";
	let start = -1;
	let end = -1;
	for (const node of wordsOf(row)) {
		const part = partOf(node, range);
		if (part !== undefined) {
			if (start < 0) start = text.length + part.from;
			end = text.length + part.to;
		}
		text += node.data;
	}
	const words = text.slice(start, end);
	start += words.length - words.trimStart().length;
	end -= words.length - words.trimEnd().length;
	return {
		entry: entryOf(row),
		author: authorOf(row),
		start,
		end,
		head: text.slice(start, Math.min(end, start + EDGE)),
		tail: text.slice(Math.max(start, end - EDGE), end),
		quote,
	};
}

/**
 * Where `passage` is in its `row` now; none where the row no longer shows it. Its place is right unless the row is
 * drawn otherwise since (another language, a formula that loaded): then the same words nearest to it are taken.
 */
export function rangeOf(row: Element, passage: Passage): Range | undefined {
	const nodes = wordsOf(row);
	const place = placeIn(nodes.map((node) => node.data).join(""), passage);
	if (place === undefined) return undefined;
	const range = row.ownerDocument.createRange();
	let at = 0;
	let started = false;
	for (const node of nodes) {
		const next = at + node.length;
		if (!started && place.start < next) {
			range.setStart(node, place.start - at);
			started = true;
		}
		if (started && place.end <= next) {
			range.setEnd(node, place.end - at);
			return range;
		}
		at = next;
	}
	return undefined;
}

type Place = { readonly start: number; readonly end: number };

export function placeIn(
	text: string,
	{ start, end, head, tail }: Omit<Passage, "entry" | "author" | "quote">,
): Place | undefined {
	const at = (place: Place) => text.startsWith(head, place.start) && text.slice(0, place.end).endsWith(tail);
	if (end <= text.length && at({ start, end })) return { start, end };
	const starts = nearest(text, head, start);
	if (starts === undefined) return undefined;
	const ends = nearest(text, tail, starts + (end - start) - tail.length, starts);
	return ends === undefined ? undefined : { start: starts, end: ends + tail.length };
}

/** Where `words` start in `text` nearest to `near`, not before `from`. */
function nearest(text: string, words: string, near: number, from = 0): number | undefined {
	let best: number | undefined;
	for (let at = text.indexOf(words, from); at >= 0; at = text.indexOf(words, at + 1)) {
		if (best !== undefined && Math.abs(at - near) >= Math.abs(best - near)) break;
		best = at;
	}
	return best;
}

/**
 * Brings `at` to the middle of the chat. Pi's list follows its end: it takes a scroll up for a change of layout, and
 * goes back, when rows it had not laid out before come into view with it, or when it lands where the list just went
 * back from. So this looks for some frames whether `at` stayed, and scrolls again, each time a little further.
 */
export function bringToSight(at: Element): void {
	const list = at.closest("[data-transcript-scroller]");
	if (list === null) return;
	let tries = 0;
	let frames = 20;
	const look = () => {
		const room = list.getBoundingClientRect();
		const { top, bottom } = at.getBoundingClientRect();
		if (tries === 0 || bottom < room.top || top > room.bottom) {
			at.scrollIntoView({ block: "center" });
			list.scrollTop -= 4 * tries++;
		}
		if (frames-- > 0 && at.isConnected) requestAnimationFrame(look);
	};
	look();
}
