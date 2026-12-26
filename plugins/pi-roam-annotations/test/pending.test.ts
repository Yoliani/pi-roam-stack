// The comments to send, and the message box that carries them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { CommentsMention } from "../contract.ts";
import { placeIn } from "../passages.ts";
import { type Box, commentsIn, labelOf, putInBox, sentIn, takeWords, withBox } from "../pending.ts";
import { commentOf } from "./comments.ts";

type Segment = string | MentionChip;

/** A message box holding `value`, as Pi's counts places: a chip is one character. */
function boxOf(...value: Segment[]) {
	const box = {
		value: value as readonly Segment[],
		getValue: () => box.value,
		insert: (content: string | MentionChip, { at = "end" }: { at?: "end" | { start: number; end: number } } = {}) => {
			const units = box.value.flatMap((segment): Segment[] =>
				typeof segment === "string" ? [...segment] : [segment],
			);
			const place = at === "end" ? { start: units.length, end: units.length } : at;
			units.splice(place.start, place.end - place.start, content);
			box.value = units.reduce<Segment[]>((all, unit) => {
				const last = all.at(-1);
				if (typeof unit === "string" && typeof last === "string") all[all.length - 1] = last + unit;
				else if (unit !== "") all.push(unit);
				return all;
			}, []);
			return true;
		},
	};
	return box as typeof box & Box;
}
const words = (box: { readonly value: readonly Segment[] }) =>
	box.value.map((segment) => (typeof segment === "string" ? segment : `[${segment.label.split(":")[0]}]`)).join("");

const [a, b, c] = [
	commentOf("a", "A", { entry: 2 }),
	commentOf("b", "B", { entry: 1 }),
	commentOf("c", "C", { entry: 3 }),
];

it("puts the comments in the box as one mention, in the conversation's order", () => {
	const box = boxOf("Please ");
	putInBox(box, [a, b], "2 comments");
	assert.equal(words(box), "Please [2 comments]");
	assert.deepEqual(commentsIn(box.value), [b, a]);
});

it("changes them where they stand, and leaves nothing of them once none is left", () => {
	const box = boxOf();
	putInBox(box, [a], "1 comment");
	box.insert(" do these", {});
	putInBox(box, [a, c], "2 comments");
	assert.equal(words(box), "[2 comments] do these");
	putInBox(box, [], "");
	assert.equal(words(box), "do these");
});

it("leaves the box alone when it holds these comments already", () => {
	const box = boxOf();
	putInBox(box, [a, b], "2 comments");
	const { value } = box;
	putInBox(box, [b, a], "2 comments");
	assert.equal(box.value, value);
});

it("makes one of two mentions, as a message that came back leaves them", () => {
	const box = boxOf();
	putInBox(box, [a], "1 comment");
	const [first] = box.value;
	box.insert("\nand ", {});
	box.insert(first as MentionChip, {});
	putInBox(box, commentsIn(box.value), "1 comment");
	assert.equal(words(box), "[1 comment]\nand ");
});

it("says the comments in the message's text, never the quotes", () => {
	assert.equal(
		labelOf([a, commentOf("d", "Two\nlines", { quote: "secret" })], "2 comments"),
		"2 comments: A · Two lines",
	);
	assert.ok(labelOf([commentOf("d", "x".repeat(4_000))], "1 comment").length < 1_020);
});

it("takes the words of a deleted mention out", () => {
	const box = boxOf("Fix @2 comments now");
	takeWords(box, "2 comments");
	assert.equal(words(box), "Fix  now");
});

it("keeps in the list what the box lost, and takes in what came back to it", () => {
	assert.deepEqual(withBox([a, c], []), [a, c]);
	assert.deepEqual(withBox([a], [b, c]), [b, a, c]);
	assert.deepEqual(withBox([a], [{ ...a, text: "As before the edit" }]), [{ ...a, text: "As before the edit" }]);
	const list = [b, a];
	assert.equal(withBox(list, [a]), list, "the same list where nothing differs");
});

it("reads a mention of another shape as none", () => {
	const chip = {
		kind: "mention",
		id: "1",
		label: "x",
		type: CommentsMention.name,
		subject: { comments: [{ id: 1 }] },
	};
	assert.deepEqual(commentsIn([chip as unknown as MentionChip]), []);
});

it("finds the comments of sent and queued messages", () => {
	const input = (...comments: object[]) => ({
		kind: INPUT_ENTRY,
		data: { author: {}, mentions: [{ type: CommentsMention.name, subject: { comments } }] },
	});
	const view = {
		entries: [input(a), { kind: "pi.assistant" }],
		docs: { "pi.inbox": { items: [{ entry: input(b) }, {}] } },
	};
	assert.deepEqual(sentIn(view as unknown as ConversationView), new Set(["a", "b"]));
	assert.deepEqual(sentIn(null), new Set());
});

it("finds a passage at its place, else the same words nearest to it", () => {
	const text = "a day here and a day there";
	const day = (start: number) => ({ start, end: start + 3, head: "day", tail: "day" });
	assert.deepEqual(placeIn(text, day(17)), { start: 17, end: 20 }, "the second, as selected");
	assert.deepEqual(placeIn(`x${text}`, day(17)), { start: 18, end: 21 });
	assert.deepEqual(placeIn(text, { start: 1, end: 12, head: "day h", tail: "and a" }), { start: 2, end: 16 });
	assert.equal(placeIn("nothing of it", day(17)), undefined);
});
