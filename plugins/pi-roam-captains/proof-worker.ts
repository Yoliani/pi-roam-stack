// A session's proof on its own worker, where its entries are: nothing but a short digest leaves it. Asked for, it reads;
// it starts no run and writes nothing. It holds what it read, so the next time only what is new is read.

import {
	type Context,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionProof } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";
import { type Conversation, type Fact, factOf, proofOf } from "./proof.ts";

/** How many entries are read at once: other work of the worker goes on in between. */
const PAGE = 100;
/** The most entries read of a session, the newest; and the most of its subagents', the newest started. */
export const ENTRIES_MAX = 20_000;
const SUBAGENTS_MAX = 50;

/** What is known of a conversation: its facts from entry `from` to `to`. */
type Held = { facts: Fact[]; to: number; whole: boolean };

const breath = () => new Promise<void>((done) => setImmediate(done));

/** Serves `SessionProof` on a session's worker. */
export function serveProof(host: FacetHost<PiRoamPrincipal>): void {
	const held = new Map<string, Held>();
	/** One reading at a time; the next finds what this one read. */
	let reading: Promise<unknown> = Promise.resolve();

	/** Brings what is held of conversation `key` up to its end. */
	const read = async (
		open: OpenHarness,
		key: string,
		since: number,
		room: number,
		context: Context,
	): Promise<Held> => {
		const known = held.get(key);
		const conversation = await open.durable.conversation(
			conversationId(key as Parameters<typeof conversationId>[0]),
			context,
		);
		if (conversation === undefined) return known ?? { facts: [], to: 0, whole: false };
		const first = Math.max(since, known?.to ?? 0) + 1;
		const found: Fact[] = [];
		let to = known?.to ?? 0;
		let count = 0;
		let cursor: Parameters<typeof conversation.entries>[2];
		do {
			const query = { minEntryId: first as never, order: "descending" as const };
			const page = await conversation.entries(query, PAGE, cursor, context);
			for (const entry of page.items) {
				to = Math.max(to, entry.id);
				const fact = factOf(entry);
				if (fact !== undefined) found.push(fact);
			}
			count += page.items.length;
			cursor = page.next;
			await breath();
		} while (cursor !== undefined && count < room);
		// Past the most that is read what came before is given up, and it says so.
		const isWhole = cursor === undefined;
		const facts = isWhole ? [...(known?.facts ?? []), ...found.reverse()] : found.reverse();
		const now = { facts, to, whole: isWhole && (known?.whole ?? true) };
		held.set(key, now);
		return now;
	};

	contribute(host, captainsPlugin.id("proof-read"), (self) => {
		const harness = self.registry(SessionHarness);
		// Another harness may have another history.
		self.onLive(async (ctx) => {
			for (let last = harness.value; ; ) {
				last = await until(harness, (now) => now !== last, ctx);
				held.clear();
			}
		});
	});

	host.serve(
		SessionProof,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const look = async (upTo: number | undefined, context: Context) => {
				const open = (await until(harness, (now) => now !== undefined, context))!;
				const set = await until(settings, (now) => now?.known === true, context);
				if (set?.known !== true) throw invalid("args", "captains: this session has no conversation");
				const homeOf = async (key: typeof set.main) => (await open.location(key, context))?.folder ?? "";
				const main = await read(open, set.main, 0, ENTRIES_MAX, context);
				const conversations: Conversation[] = [{ name: "", home: await homeOf(set.main), facts: main.facts }];
				let { whole } = main;
				let room = ENTRIES_MAX;
				const agents = [...set.conversations].filter(([key, { name }]) => key !== set.main && name !== undefined);
				if (agents.length > SUBAGENTS_MAX) whole = false;
				for (const [key, { name = "", forkedAt = 0 }] of agents.reverse().slice(0, SUBAGENTS_MAX)) {
					// A fork's history begins with the main conversation's.
					const own = room > 0 ? await read(open, key, forkedAt, room, context) : undefined;
					if (own === undefined) whole = false;
					else {
						room -= own.facts.length;
						whole &&= own.whole;
						conversations.push({ name, home: await homeOf(key), facts: own.facts });
					}
				}
				return proofOf(conversations, whole, upTo ?? main.to);
			};
			return {
				look: ({ upTo }, ctx) => {
					const next = reading.then(() => look(upTo, ctx));
					reading = next.catch(() => undefined);
					return next;
				},
			};
		},
		{ admit: admitBySessionAccess(SessionProof) },
	);
}
