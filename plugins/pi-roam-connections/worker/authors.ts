// Everyone who wrote in this session, in any of its conversations, with what still waits for the
// agent: the server keeps a personal account out as soon as one
// of them isn't its owner. This only ever adds a reason to refuse.
import type { Context } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationId, type EntryId, InboxDoc, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { fromSession } from "../contract.ts";

const PAGE = 200;

/** Entries never change, so each conversation is read on from where it was left. */
export class Authors {
	readonly #seen = new Map<ConversationId, { readonly last: EntryId | undefined; readonly who: Set<string> }>();

	async read(api: Pick<ToolExecutionApi, "commit">, context: Context): Promise<string[]> {
		return api.commit(async (tx) => {
			const all = new Set<string>();
			let conversations: Parameters<typeof tx.scanConversations>[2];
			do {
				const page = await tx.scanConversations({}, PAGE, conversations);
				for (const { id } of page.items) {
					const seen = this.#seen.get(id) ?? { last: undefined, who: new Set<string>() };
					const { last } = seen;
					let newest = last;
					let entries: Parameters<typeof tx.scanEntries>[2];
					do {
						const query = { conversationId: id, order: "ascending" as const };
						const found = await tx.scanEntries(
							last === undefined ? query : { ...query, minEntryId: last },
							PAGE,
							entries,
						);
						for (const entry of found.items) {
							newest = entry.id;
							const who = authorOf(entry);
							if (who !== undefined) seen.who.add(who);
						}
						entries = found.next;
					} while (entries !== undefined);
					this.#seen.set(id, { last: newest, who: seen.who });
					for (const who of seen.who) all.add(who);
					// What was sent while the agent works is only an entry once the agent takes it up.
					for (const item of (await tx.doc(InboxDoc, id)).items) {
						const who = item.entry && authorOf(item.entry as Parameters<typeof authorOf>[0]);
						if (who !== undefined) all.add(who);
					}
				}
				conversations = page.next;
			} while (conversations !== undefined);
			return [...all];
		}, context);
	}
}

function authorOf(entry: { readonly kind: string; readonly data?: unknown }): string | undefined {
	const author =
		entry.kind === ChatEntry.kind
			? // Only Pi's sessions plugin writes this kind.
				(entry.data as { author: { kind: "person"; person: string } }).author
			: inputAuthor(entry);
	if (author?.kind === "person") return author.person;
	if (author?.kind === "agent") return fromSession(author.session);
	return undefined;
}
