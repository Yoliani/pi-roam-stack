// A guest's words in this chat. Its agent reads them marked as another party's, with its next turn or, when it called
// the guest itself, in a turn of their own. Sent twice with one request id, they are there once.
// Adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import type { Context, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import type { Conversation } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { guestSaid, letterText } from "../agent-text.ts";
import { GuestLetter, GuestPost } from "../contract.ts";
import { guestsPlugin } from "../plugin.ts";

type Post = {
	readonly guest: ThingId;
	readonly name: string;
	readonly text: string;
	readonly request: string;
	readonly turn: boolean;
};

export async function post(
	{ guest, name, text, request, turn }: Post,
	conversation: Conversation,
	open: OpenHarness,
	context: Context,
): Promise<void> {
	const author = { kind: "plugin", plugin: guestsPlugin.name, name } as const;
	const entry = { kind: GuestPost.kind, data: { guest, text } };
	const said = guestSaid(name, text);
	if (turn) {
		await open.submit(undefined, { text: said, author, entry, requestId: request, whenBusy: "followUp" }, context);
		return;
	}
	const draft = inputDraft(author, said, [], entry);
	const model = [{ role: "user" as const, content: draft.content, timestamp: Date.now() }];
	await conversation.commit(async (tx) => {
		if (await tx.submissionByRequest(conversation.id, request)) return;
		await conversation.admit(tx, { type: "write", requestId: request, entry: { ...draft.entry, model } });
	}, context);
}

/** A guest's message to the captain whose chat this is. It waits for a run under way to end and starts one of its own. */
export async function postLetter(
	{
		guest,
		name,
		text,
		letter,
		captain,
		lift,
	}: Omit<Post, "request" | "turn"> & {
		readonly letter: string;
		readonly captain: WorkspaceId;
		readonly lift: string;
	},
	open: OpenHarness,
	context: Context,
): Promise<void> {
	const author = { kind: "plugin", plugin: guestsPlugin.name, name } as const;
	const entry = { kind: GuestLetter.kind, data: { guest, text, captain, lift } };
	const requestId = `${guestsPlugin.name}:letter:${letter}`;
	const said = letterText(name, letter, text, lift === "");
	await open.submit(undefined, { text: said, author, entry, requestId, whenBusy: "followUp" }, context);
}
