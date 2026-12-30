// What waits to go to a captain: its crew's reports and what a person decided about its goal. Each is stored first, in the
// order they came, then goes to its chat once. Those that come close together go as one message, so a captain wakes
// once for the group (`TOGETHER`); a failure or a question goes at once, with what came before it.
//
// While the chat is away (archived, deleted or moved out of its place) they wait for one: the same one restored, or a
// new one. Nothing tells server code of a restore, so the place's sessions are followed then. All of it starts again
// with the server, and needs nobody to open the chat.

import {
	type Context,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	until,
	untilAborted,
	Workspace,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { ServerInput } from "@earendil-works/pi-roam/v1/sessions";
import type { Outcome } from "./contract.ts";
import { onSession } from "./control.ts";
import { mayTell } from "./follow.ts";
import { sessionsIn } from "./members.ts";
import { CAPTAINS, captainsPlugin } from "./plugin.ts";
import { keepProof, reportedProof } from "./proof-server.ts";
import { asks } from "./spoken.ts";
import { CaptainStore, type HeldRow } from "./store.ts";
import { crewTool } from "./texts.ts";

/** Delivers what is kept (`HeldRow`), for as long as the server runs. */
export const HeldReports = captainsPlugin.local("held-reports", {
	version: 1,
	params: {},
	members: {
		/** Looks again at captain `captain`: something was just kept for it, or it has a new chat. */
		look: method(obj({ captain: WorkspaceId })),
	},
});

/** The waits after a delivery that failed, in ms; the last one from then on. */
const PAUSES = [1_000, 5_000, 15_000, 60_000];

/** Serves `HeldReports` on `host`, and holds it so it runs by itself. */
export function serveHeldReports(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HeldReports, (_params, self) => {
		const store = self.get(CaptainStore, {});
		const runtime = self.registry(ServerRuntime);
		/** The captains attended to now, each with what makes it look again. */
		const attended = new Map<WorkspaceId, AbortController>();
		let life: Context | undefined;

		/** Captain `captain`'s chat, once it is in its place. */
		const chatOf = (captain: WorkspaceId, context: Context) =>
			runtime.value.host.root(async (root) => {
				const row = await store.of({ captain }, root);
				if (row === null || row.session === "") throw new Error(`captains: ${captain} has no chat`);
				const { session } = row;
				const place = await root.get(Workspace, { workspace: captain });
				await until(place.children, ({ rows }) => rows.some(({ workspace }) => workspace === session), root);
				return session;
			}, context);

		const send = (input: ServerInput, chat: SessionId, context: Context) =>
			runtime.value.host.root(
				(root) => onSession(runtime.value.host, chat, root, (control, own) => control.send(input, own)),
				context,
			);

		/** Those of `rows` the captain may not be told any more, by their `seq`. */
		const withdrawn = (rows: readonly HeldRow[], context: Context) =>
			runtime.value.host.root(async (root) => {
				const may = await Promise.all(rows.map((row) => mayTell(row, root)));
				return rows.filter((_row, index) => !may[index]).map(({ seq }) => seq);
			}, context);

		/** `rows` with what each one's session really checked under its report: read here, once for all that go together. */
		const withChecks = (captain: WorkspaceId, rows: readonly HeldRow[], context: Context) =>
			runtime.value.host.root(async (root) => {
				const crew = (await store.of({ captain }, root))?.crew;
				return Promise.all(
					rows.map(async (row) => {
						const { from, session, run, text } = row;
						// A post is no report: nothing is claimed to be checked in it.
						if (from === "goal" || from === "board") return row;
						const checks = await reportedProof(runtime.value.host, session, run, root, async (proof) => {
							if (from === "crew" && crew !== undefined) await keepProof(store, crew, session, proof, root);
						});
						return { ...row, text: `${text}${checks}` };
					}),
				);
			}, context);

		/** Delivers what is kept for `captain`, a message after the other, until nothing is; `context` ends with the server. */
		const attend = async (captain: WorkspaceId, context: Context): Promise<void> => {
			let failed = 0;
			for (const ended = () => context.abortSignal?.aborted === true; !ended(); ) {
				const again = new AbortController();
				attended.set(captain, again);
				// Asked to look again, it stops waiting; a report on its way is never cut off.
				const waiting = withAbortSignal(again.signal, context);
				let sending = false;
				try {
					const wait = await store.dueIn({ captain, now: epochNow() }, context);
					if (wait === null) {
						// Asked to look meanwhile: what was just kept may have come after the reading.
						if (again.signal.aborted) continue;
						attended.delete(captain);
						return;
					}
					if (wait > 0) {
						// Another report ends this wait: then it is counted anew.
						await pause(wait, waiting);
						continue;
					}
					const chat = await chatOf(captain, waiting);
					// The chat may have been away for long: what it may hear is asked now.
					await store.drop(
						{ captain, seqs: await withdrawn(await store.waiting({ captain }, context), context) },
						context,
					);
					const taken = await store.take({ captain }, context);
					if (taken.length === 0) continue;
					sending = true;
					// Tried before, they may have arrived: what is left of them goes as the same message, which the chat takes
					// once. Nothing left: they are over, arrived or not.
					const checked = await withChecks(captain, taken, context);
					const gone = await withdrawn(taken, context);
					const left = checked.filter(({ seq }) => !gone.includes(seq));
					if (left.length > 0) await send(messageOf(checked, left), chat, context);
					await store.sent({ captain }, context);
					failed = 0;
				} catch (error) {
					if (ended()) return;
					if (again.signal.aborted && !sending) continue;
					// Its place can't be followed while the captain itself is archived: no failure, only a wait.
					if (sending && failed === 0)
						reportError(`captains: a report kept for ${captain} is not delivered yet`, error, context);
					await pause(PAUSES[Math.min(failed++, PAUSES.length - 1)]!, waiting);
				}
			}
		};

		const look = (captain: WorkspaceId): void => {
			const now = attended.get(captain);
			if (now !== undefined) now.abort();
			// Not running yet: its start looks at every captain.
			else if (life !== undefined) void attend(captain, life);
		};

		self.onLive(async (ctx) => {
			life = ctx;
			for (const captain of await store.heldFor({}, ctx)) look(captain);
			await untilAborted(ctx).finally(() => {
				life = undefined;
				attended.clear();
			});
		});
		return {
			look: async ({ captain }) => {
				look(captain);
				return null;
			},
		};
	});
	contribute(host, captainsPlugin.id("held-reports-kept"), (self) => void self.get(HeldReports, {}));
}

/** What a session did that its captain hears of: `words` alone are looked at for a question, `text` is what it reads. */
type News = {
	readonly captain: WorkspaceId;
	readonly session: SessionId;
	/** Names the run: told again, it is kept once. */
	readonly run: string;
	readonly name: string;
	readonly text: string;
	readonly words: string;
	readonly outcome: Outcome;
	/** `project`: it is told only while the captain follows that session. */
	readonly from?: "crew" | "project";
};

/** Keeps `news` for its captain, and has it delivered in its turn. `root` is the server's. */
export async function tell({ words, outcome, ...news }: News, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await root.get(CaptainStore, {});
	const chat = (await store.of({ captain: news.captain }, root))?.session;
	const away = !(await sessionsIn(news.captain, root)).some((each) => each.session === chat);
	await store.hold({ ...news, heldAt: epochNow(), away, urgent: outcome !== "answered" || asks(words) }, root);
	await (await root.get(HeldReports, {})).look({ captain: news.captain }, root);
}

/** Waits `ms`, or until `context` ends. */
export async function pause(ms: number, context: Context): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		new Promise((done) => {
			timer = setTimeout(done, ms);
		}),
		untilAborted(context),
	]).catch(() => undefined);
	clearTimeout(timer);
}

/**
 * `rows`, the oldest first, as the one input they reach the captain in. A report alone is its session's own message, by
 * the id it always had. The same rows make the same input: sent twice, it is placed once. `left`: those of them it still
 * says something of. Its author and id stay those of all `rows`, which no words show, so it is still placed once.
 */
export function messageOf(rows: readonly HeldRow[], left: readonly HeldRow[] = rows): ServerInput {
	const [first] = rows;
	if (first === undefined) throw new Error("captains: nothing to send");
	const whenBusy = "steer" as const;
	if (rows.length === 1) {
		const author =
			first.from !== "goal" ? ({ kind: "agent", session: first.session, name: first.name } as const) : CAPTAINS;
		return { text: textOf(first), author, requestId: `report:${first.run}`, whenBusy };
	}
	const parts = left.map((row, index) => {
		const from = row.from !== "goal" ? `${row.name.replace(/\s+/g, " ")}, session ${row.session}` : row.name;
		return `${left.length === 1 ? "" : `[${index + 1} of ${left.length}] `}${from}:\n${textOf(row)}`;
	});
	return {
		text:
			left.length === 1
				? parts.join()
				: `${left.length} messages came close together, the oldest first.\n\n${parts.join("\n\n")}`,
		author: { ...CAPTAINS, name: "Crew" },
		requestId: `reports:${first.session}:${first.run}`,
		whenBusy,
	};
}

/** A kept report as the captain reads it: since when it waits for a chat, and how many before it were left out. */
export function textOf({ text, heldAt, before, away }: HeldRow): string {
	const left =
		before === 0
			? ""
			: `[${before} earlier ${before === 1 ? "report was" : "reports were"} left out: too many came while your chat was ` +
				`away. ${crewTool("list")} shows your crew, ${crewTool("read")} a session's answers.]\n`;
	const kept = away ? `[Kept for you since ${new Date(heldAt).toISOString()}: your chat was away.]\n` : "";
	return `${left}${kept}${text}`;
}
