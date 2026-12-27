// Which mail or file a question is about, as Google named it in an earlier answer in the same chat.
import { obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";

/** The inputs that name one thing by an ID nobody can read, and what it is. */
export const NAMED = {
	threadId: "thread",
	messageId: "mail",
	replyToMessageId: "mail",
	draftId: "draft",
	fileId: "file",
	sharedDriveId: "sharedDrive",
} as const;
export type Named = keyof typeof NAMED;
export type What = (typeof NAMED)[Named];

export const About = obj({
	/** The input it is for. */
	field: str<Named>(),
	/** A mail's subject or a file's name, `""` when only the rest is known. */
	title: str(),
	from: opt(str()),
	date: opt(str()),
});
export type About = Static<typeof About>;

/** The input of a call that names one thing. */
export const namedIn = (args: Readonly<Record<string, unknown>>): Named | undefined =>
	(Object.keys(NAMED) as Named[]).find((field) => typeof args[field] === "string" && args[field] !== "");
