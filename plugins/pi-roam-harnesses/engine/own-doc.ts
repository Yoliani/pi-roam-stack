// The harnesses' own subagents in the session's own store, and told to the page: one small document with the list, and one
// for what each of them did, so that a list never carries steps nobody looks at.

import {
	BACKGROUND_CONTEXT,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	type ConversationId,
	defineDoc,
	defineDocFamily,
} from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessOwn, HarnessOwnSteps, isAtWork, type OwnAgent, type OwnEntry } from "./own.ts";
import { ENTRIES_MAX, type KeptAgent, type OwnAgents } from "./own-kept.ts";

/** This run of the worker: what stood as at work under another one was cut with it. */
const RUN = crypto.randomUUID();
/** How often what is new is stored, at most. */
const KEEP_MS = 500;
/** How many changes are stored one by one before the whole is. */
const CHANGES = 60;

/** `by`: the run of the worker that wrote it. */
type Kept = { agents: { session: string; next: number; row: OwnAgent }[]; made: number; by: string };
const OwnDoc = defineDoc<Kept>({
	kind: harnessesPlugin.id("own-agents"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ agents: [], made: 0, by: "" }),
	checkpointWhen: (_value, _ops, { deltasSinceBase }) => deltasSinceBase >= CHANGES,
});

const OwnStepsDoc = defineDocFamily<{ entries: OwnEntry[] }, null>({
	kind: harnessesPlugin.id("own-steps"),
	version: 1,
	family: true,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ entries: [] }),
	checkpointWhen: (_value, _ops, { deltasSinceBase }) => deltasSinceBase >= CHANGES,
});

/** Stops one of a chat's: how the page's press reaches the harness at work. */
export type StopOwn = (conversation: ConversationId, agent: string) => boolean;

export async function loadOwn(
	own: OwnAgents,
	durable: OpenHarness["durable"],
	conversation: ConversationId,
): Promise<void> {
	const { agents, made } = await durable.commit(async (tx) => {
		const kept = await tx.doc(OwnDoc, conversation);
		return { agents: kept.agents.map((one): KeptAgent => ({ ...one, row: { ...one.row } })), made: kept.made };
	}, BACKGROUND_CONTEXT);
	own.load(agents, made);
}

/** Stores what is new of `own` from now on; answers how to store it at once. `isEnding`: the session may be closed already. */
export function keepOwn(
	own: OwnAgents,
	durable: OpenHarness["durable"],
	conversation: ConversationId,
	isEnding: () => boolean,
): () => Promise<void> {
	let timer: NodeJS.Timeout | undefined;
	let writes = Promise.resolve();
	const write = async () => {
		const change = own.drain();
		if (change === undefined) return;
		const { agents, made, lines, gone } = change;
		await durable.commit(async (tx) => {
			const kept = await tx.doc(OwnDoc, conversation);
			// Only what differs, so that a word of one doesn't tell all of them again.
			agents.forEach((one, at) => {
				if (JSON.stringify(kept.agents[at]) !== JSON.stringify(one)) kept.agents[at] = one;
			});
			if (kept.agents.length > agents.length) kept.agents.splice(agents.length);
			if (kept.made !== made) kept.made = made;
			if (kept.by !== RUN) kept.by = RUN;
			for (const [id, news] of lines) {
				const { entries } = await tx.doc(OwnStepsDoc, conversation, id, null);
				for (const [n, entry] of news) {
					const at = entries.findLastIndex((one) => one.n === n);
					if (at >= 0) entries[at] = { n, entry };
					else entries.push({ n, entry });
				}
				if (entries.length > ENTRIES_MAX) entries.splice(0, entries.length - ENTRIES_MAX);
			}
			for (const id of gone) await tx.retireDoc(OwnStepsDoc, conversation, id);
		}, BACKGROUND_CONTEXT);
	};
	const flush = () => {
		clearTimeout(timer);
		timer = undefined;
		writes = writes.then(write).catch((error: unknown) => {
			// What stood as at work is read as cut then.
			if (!isEnding()) reportError("harnesses: its subagents", error, BACKGROUND_CONTEXT);
		});
		return writes;
	};
	own.changed = () => {
		timer ??= setTimeout(() => void flush(), KEEP_MS);
		timer.unref();
	};
	return flush;
}

/** As it is read: what worked under a run of the worker that is gone doesn't work any more. */
const shown = ({ agents, by }: Kept): OwnAgent[] =>
	agents.map(({ row }) =>
		by === RUN || !isAtWork(row) ? row : { ...row, state: "stopped", until: row.since, canStop: false },
	);

export function serveOwn(host: FacetHost<PiRoamPrincipal>, stop: StopOwn): void {
	host.serve(
		HarnessOwn,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const id = conversationId(conversation);
			const followed = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
				const observed = await open.durable.observeDoc(OwnDoc, id, observer, ctx);
				if (observed !== undefined) return observed;
				// Durable observes only a document that is there.
				await open.durable.commit(async (tx) => void (await tx.doc(OwnDoc, id)), ctx);
				return (await open.durable.observeDoc(OwnDoc, id, observer, ctx))!;
			});
			return { agents: () => self.derive([followed], ([kept]) => (kept === null ? [] : shown(kept as Kept))) };
		},
		{ admit: admitBySessionAccess(HarnessOwn) },
	);
	host.serve(
		HarnessOwnSteps,
		({ conversation, agent }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const id = conversationId(conversation);
			const followed = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
				const observed = await open.durable.observeDoc(OwnStepsDoc, id, agent, observer, ctx);
				if (observed !== undefined) return observed;
				await open.durable.commit(async (tx) => {
					const { agents } = await tx.doc(OwnDoc, id);
					// Nobody makes documents by asking for what isn't there.
					if (!agents.some(({ row }) => row.id === agent)) throw invalid("args", "harnesses: no such subagent");
					await tx.doc(OwnStepsDoc, id, agent, null);
				}, ctx);
				return (await open.durable.observeDoc(OwnStepsDoc, id, agent, observer, ctx))!;
			});
			return {
				entries: () => self.derive([followed], ([kept]) => (kept as { entries: OwnEntry[] } | null)?.entries ?? []),
				halt: async () => {
					if (!stop(id, agent)) throw invalid("args", "harnesses: it can't be stopped alone now");
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(HarnessOwnSteps) },
	);
}
