// The reports kept for a captain whose chat is away: archived, deleted or moved out of its place. They are stored in the
// order they came and go to its chat, each once, as soon as one is there: the same one restored, or a new one.
//
// Nothing tells server code of a restore, so while a captain has reports kept, its place's sessions are followed. That
// starts again with the server, and needs nobody to open the chat.

import {
	type Context,
	contribute,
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
import { onSession } from "./control.ts";
import { captainsPlugin } from "./plugin.ts";
import { CaptainStore, type HeldRow } from "./store.ts";
import { crewTool } from "./texts.ts";

/** Delivers what is kept (`HeldRow`), for as long as the server runs. */
export const HeldReports = captainsPlugin.local("held-reports", {
	version: 1,
	params: {},
	members: {
		/** Looks again at captain `captain`: a report was just kept for it, or it has a new chat. */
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

		const send = (held: HeldRow, chat: SessionId, context: Context) => {
			const input = {
				text: textOf(held),
				author: { kind: "agent", session: held.session, name: held.name },
				// As a report sent at once has it: one that did arrive is not placed twice.
				requestId: `report:${held.run}`,
				whenBusy: "steer",
			} as const;
			return runtime.value.host.root(
				(root) => onSession(runtime.value.host, chat, root, (control, own) => control.send(input, own)),
				context,
			);
		};

		/** Delivers what is kept for `captain`, one after the other, until nothing is; `context` ends with the server. */
		const attend = async (captain: WorkspaceId, context: Context): Promise<void> => {
			let failed = 0;
			for (const ended = () => context.abortSignal?.aborted === true; !ended(); ) {
				const again = new AbortController();
				attended.set(captain, again);
				// Asked to look again, it stops waiting; a report on its way is never cut off.
				const waiting = withAbortSignal(again.signal, context);
				let sending = false;
				try {
					const held = await store.firstHeld({ captain }, context);
					if (held === null) {
						// Asked to look meanwhile: what was just kept may have come after the reading.
						if (again.signal.aborted) continue;
						attended.delete(captain);
						return;
					}
					const chat = await chatOf(captain, waiting);
					sending = true;
					await send(held, chat, context);
					await store.dropHeld({ captain, seq: held.seq }, context);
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

/** Waits `ms`, or until `context` ends. */
async function pause(ms: number, context: Context): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		new Promise((done) => {
			timer = setTimeout(done, ms);
		}),
		untilAborted(context),
	]).catch(() => undefined);
	clearTimeout(timer);
}

/** A kept report as the captain reads it: since when it is there, and how many before it were left out. */
export function textOf({ text, heldAt, before }: HeldRow): string {
	const left =
		before === 0
			? ""
			: `[${before} earlier ${before === 1 ? "report was" : "reports were"} left out: too many came while your chat was ` +
				`away. ${crewTool("list")} shows your crew, ${crewTool("read")} a session's answers.]\n`;
	return `${left}[Kept for you since ${new Date(heldAt).toISOString()}: your chat was away.]\n${text}`;
}
