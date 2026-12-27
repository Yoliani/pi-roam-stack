// The checklist in the session's own store, on its worker: it goes with the session, through restarts, compaction and a
// handoff, and a person's change is told to the agent in the same commit that marks it as told. Never twice, never lost.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	addStep,
	type Book,
	emptyBook,
	endList,
	moveStep,
	type Person,
	progressOf,
	removeStep,
	rewordStep,
	takeUntold,
	tickStep,
} from "./book.ts";
import { SessionChecklist, STEPS_MAX, ToldEntry } from "./contract.ts";
import { messages } from "./messages.ts";
import { checklistPlugin } from "./plugin.ts";

export const BookDoc = defineDoc<Book>({
	kind: checklistPlugin.id("book"),
	version: 1,
	scope: "session",
	initial: emptyBook,
	checkpointWhen: (_value, _ops, { deltasSinceBase }) => deltasSinceBase >= 32,
});

/** Several changes in a row are told together. */
const GATHER_MS = 1_000;

type Settings = SessionSettings;

export type Teller = {
	/** Tells the agent now. It doesn't start a run: an idle agent reads it with the next message it gets. */
	readonly now: (context: Context) => Promise<void>;
	readonly soon: () => void;
};

/** `settings` say which conversation is the main one: its agent keeps the list. */
export function teller(
	harness: { readonly value: OpenHarness | undefined },
	settings: { readonly value: Settings | undefined | null },
): Teller {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const now = async (context: Context): Promise<void> => {
		const open = harness.value;
		const known = settings.value;
		if (open === undefined || open.closing || !known?.known) return;
		const book = await open.durable.snapshot(BookDoc, context);
		if (book === undefined || book.untold.length === 0) return;
		const main = await open.durable.conversation(conversationId(known.main), context);
		if (main === undefined) return;
		const tellOne = () =>
			open.durable.commit(async (tx) => {
				const taken = takeUntold(await tx.doc(BookDoc));
				if (taken === undefined) return false;
				const { person, name } = taken.told;
				const { content } = inputDraft({ kind: "person", person, name }, taken.text, []);
				await main.admit(tx, {
					type: "write",
					entry: {
						kind: ToldEntry.kind,
						data: taken.told,
						model: [{ role: "user", content, timestamp: Date.now() }],
					},
				});
				return true;
			}, context);
		while (await tellOne());
	};
	return {
		now,
		soon: () => {
			clearTimeout(timer);
			timer = setTimeout(() => void now(BACKGROUND_CONTEXT).catch(() => undefined), GATHER_MS);
			timer.unref();
		},
	};
}

export function serveChecklist(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionChecklist,
		(_params, principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const tell = teller(harness, self.registry(SessionSettings));
			self.retryOn(harness);
			const followed = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
				const observed = await open.durable.observeDoc(BookDoc, observer, ctx);
				if (observed !== undefined) return observed;
				// Durable observes only a document that is there.
				await open.durable.commit(async (tx) => void (await tx.doc(BookDoc)), ctx);
				return (await open.durable.observeDoc(BookDoc, observer, ctx))!;
			});
			const kept = self.derive([followed], ([value]) => value as Book | null);
			const act = async (edit: (book: Book, by: Person) => boolean, ctx: Context): Promise<null> => {
				if (principal?.kind !== "person") throw forbidden("checklist: only people change it here");
				const open = harness.value;
				if (open === undefined) throw invalid("args", "checklist: the session is just starting");
				const by = { person: principal.person, name: principal.name };
				const isDone = await open.durable.commit(async (tx) => edit(await tx.doc(BookDoc), by), ctx);
				if (!isDone) throw invalid("args", "checklist: no such step", { message: messages.message("gone") });
				tell.soon();
				return null;
			};
			return {
				list: () => self.derive([kept], ([book]) => book?.now ?? null),
				earlier: () => self.derive([kept], ([book]) => book?.earlier ?? []),
				progress: () => self.derive([kept], ([book]) => (book?.now ? progressOf(book.now) : null)),
				add: ({ text, after }, ctx) =>
					act((book, by) => {
						if ((book.now?.steps.length ?? 0) >= STEPS_MAX)
							throw invalid("args", "checklist: full", { message: messages.message("full", STEPS_MAX) });
						return addStep(book, by, text, after);
					}, ctx),
				reword: ({ id, text }, ctx) => act((book, by) => rewordStep(book, by, id, text), ctx),
				tick: ({ id, done }, ctx) => act((book, by) => tickStep(book, by, id, done), ctx),
				move: ({ id, after }, ctx) => act((book, by) => moveStep(book, by, id, after), ctx),
				remove: ({ id }, ctx) => act((book, by) => removeStep(book, by, id), ctx),
				end: (_args, ctx) => act(endList, ctx),
			};
		},
		{ admit: admitBySessionAccess(SessionChecklist) },
	);
}
