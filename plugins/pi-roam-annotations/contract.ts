// A comment and the passages it is about, as a draft keeps them and a message carries them. A message carries all of a
// person's comments as one mention, so Pi's message box sends, queues, gives back and stores them like any other.
//
// The mention's subject is a stored format and never migrated: it only grows by optional fields. Another shape is
// another mention type.

import { arr, int, lit, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { annotationsPlugin } from "./plugin.ts";

/** What one message may carry. */
export const LIMITS = {
	comments: 40,
	/** The messages one selection may reach over. */
	passages: 10,
	/** Characters of a comment. */
	text: 4_000,
	/** Characters of a quoted passage; a longer one loses its middle. */
	quote: 1_500,
	/** Bytes of all comments as the agent reads them. Pi cuts a mention at 50 KB. */
	bytes: 40_000,
} as const;

/** How much of a passage's start and end is kept to find it again. */
export const EDGE = 60;

/** Who wrote a message: the agent, the person who comments, or someone else (`""`: not known). */
const Author = union([
	obj({ kind: lit("agent") }),
	obj({ kind: lit("me") }),
	obj({ kind: lit("other"), name: str({ max: 200 }) }),
]);
export type Author = Static<typeof Author>;

/** A stretch of one message: which message, where its text shows it, and what it says. */
const Passage = obj({
	/** The transcript entry's id. */
	entry: int({ min: 1 }),
	author: Author,
	/** Places in the message's text as drawn, in UTF-16 code units. */
	start: int({ min: 0 }),
	end: int({ min: 0 }),
	/** The passage's first and last characters there: they find it when its place moved. */
	head: str({ max: EDGE }),
	tail: str({ max: EDGE }),
	/** What was selected, with its lists, code and tables written out. */
	quote: str({ min: 1, max: LIMITS.quote }),
});
export type Passage = Static<typeof Passage>;

export const Comment = obj({
	id: str({ min: 1, max: 60 }),
	passages: arr(Passage, { min: 1, max: LIMITS.passages }),
	text: str({ min: 1, max: LIMITS.text }),
});
export type Comment = Static<typeof Comment>;

export const Comments = arr(Comment, { max: LIMITS.comments });

/** A message's comments. */
export const CommentsMention = defineMentionType(annotationsPlugin.id("comments"), obj({ comments: Comments }));

/** Comments in the order of the conversation, whenever each was written. */
export function inOrder(comments: readonly Comment[]): Comment[] {
	const place = ({ passages: [first] }: Comment) => first!;
	return [...comments].sort((a, b) => place(a).entry - place(b).entry || place(a).start - place(b).start);
}
