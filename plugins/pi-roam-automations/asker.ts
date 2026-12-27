// Which person is behind what an agent does now, by its conversation: the newest message to it that isn't its own
// subagents' is theirs, or nobody's. A session an automation made can write to one a person started, whose agent would then set
// automations for it.

import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";

const PAGE = 100;
/** How far back a message is looked for, in pages; none found there counts as nobody's. */
const PAGES = 20;

export const isAskedByPerson = async (...at: Parameters<typeof askedBy>): Promise<boolean> =>
	(await askedBy(...at)) !== undefined;

/** The person who wrote last to `conversation`; `undefined`: an agent, an automation or a plugin did. */
export async function askedBy(
	{ durable }: OpenHarness,
	conversation: ConversationId,
	context: Context,
): Promise<PersonId | undefined> {
	const found = await durable.conversation(conversation, context);
	if (found === undefined) return undefined;
	return found.commit(async (tx) => {
		let at: Parameters<typeof tx.scanEntries>[2];
		for (let page = 0; page < PAGES; page++) {
			const { items, next } = await tx.scanEntries({ conversationId: found.id, order: "descending" }, PAGE, at);
			for (const entry of items) {
				const author = inputAuthor(entry);
				if (author === undefined || author.kind === "subagent" || author.kind === "conversation") continue;
				return author.kind === "person" ? author.person : undefined;
			}
			if (next === undefined) return undefined;
			at = next;
		}
		return undefined;
	}, context);
}
