// A chat tells the server what was said in it: at once when a person calls a guest, the rest when its agent is done. It
// keeps nothing of its own; after a restart it goes on where the server was told last.
// Adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import { type Conversation, type EntryRecord, LiveDoc, type Tx } from "@earendil-works/pi-roam/v1/worker";
import { names } from "../agent-text.ts";
import type { Line, Tag } from "../contract.ts";
import { answersLetter, entriesAfter, lineOf, linesBefore, type Spoken, saidAt, spoken } from "./spoken.ts";

const WINDOW = 8;
/** The last answer and what it answered. */
const EXCHANGE = 2;
/** A call this old isn't new to a chat that starts, such as a copy of another one. */
const NEW_MS = 5 * 60_000;

export type HubCalls = {
	here(context: Context): Promise<{
		readonly guests: readonly { readonly guest: ThingId; readonly name: string; readonly about: string }[];
		readonly seen: number | null;
	}>;
	heard(news: { lines: Line[]; tags: Tag[]; settled: boolean }, context: Context): Promise<unknown>;
};

/** Starts listening to `conversation`; answers how to stop. */
export async function listen(
	conversation: Conversation,
	commit: <T>(read: (tx: Tx) => Promise<T>, context: Context) => Promise<T>,
	hub: HubCalls,
	report: (error: unknown) => void,
	context: Context,
): Promise<() => Promise<unknown>> {
	let upTo: number | undefined;
	let looking = Promise.resolve();
	let queued = false;

	/** Before the message that started this chat, if it is new. */
	async function start(): Promise<number> {
		const { items } = await conversation.entries({ order: "descending" }, WINDOW, undefined, context);
		const last = items.find((entry) => spoken([entry])[0]?.by === "person");
		const isNew = last !== undefined && saidAt(last) > Date.now() - NEW_MS;
		return isNew ? (last.id as number) - 1 : ((items[0]?.id as number | undefined) ?? 0);
	}

	async function tagsIn(heard: readonly Spoken[], guests: Awaited<ReturnType<HubCalls["here"]>>["guests"]) {
		const tags: Tag[] = [];
		for (const { entry, by, person, tagged, text } of heard) {
			const called =
				by === "pi"
					? guests.filter(({ name }) => names(text, name)).map(({ guest }) => guest)
					: [...new Set(tagged)];
			if (called.length === 0) continue;
			// What a captain says after a guest wrote to it stays here: only the answer it sends on purpose goes out.
			if (by === "pi" && (await answersLetter(conversation, entry, context))) continue;
			const before = await linesBefore(conversation, entry, EXCHANGE, context);
			for (const guest of called) tags.push({ entry, guest, by: person ?? null, before });
		}
		return tags;
	}

	async function look(): Promise<void> {
		const { guests, seen } = await hub.here(context);
		upTo ??= seen ?? (await start());
		const settled = await commit(async (tx) => !(await tx.doc(LiveDoc, conversation.id)).run, context);
		const entries = await entriesAfter(conversation, upTo, context);
		const heard = spoken(entries);
		const tags = await tagsIn(heard, guests);
		if (tags.length > 0 || (settled && seen !== null && heard.length > 0))
			await hub.heard({ lines: heard.map(lineOf), tags, settled }, context);
		// Only now: after an error the same lines are read again.
		if (settled) upTo = (entries.at(-1)?.id as number | undefined) ?? upTo;
	}

	function changed(): void {
		if (queued) return;
		queued = true;
		looking = looking.then(async () => {
			queued = false;
			await look().catch((error: unknown) => {
				if (!context.abortSignal?.aborted) report(error);
			});
		});
	}

	const watch = await conversation.watch(context, { min: WINDOW });
	let last = 0;
	let running = false;
	const frame = ({ entries, docs }: { entries: readonly EntryRecord[]; docs: Readonly<Record<string, unknown>> }) => {
		const fresh = entries.filter(({ id }) => (id as number) > last);
		last = (entries.at(-1)?.id as number | undefined) ?? last;
		const live = docs[LiveDoc.definition.kind] as { readonly run?: unknown } | undefined;
		const ended = running && !live?.run;
		running = Boolean(live?.run);
		if (ended || spoken(fresh).some(({ by }) => by !== "pi")) changed();
	};
	watch.start(async (call) => {
		if (call.kind === "value") frame(call.value);
	});
	frame(watch.value);
	changed();
	return () => watch.stop();
}
