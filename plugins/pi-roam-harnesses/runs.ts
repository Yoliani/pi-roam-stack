// The conversations running now (`Runs`): one object for the Pi, alive while the plugin is, that owns every
// `ConversationRun` and so every harness process. A turn outlives the call that started it and the page that shows it;
// the plugin's end (an apply, a stop of the Pi) ends the processes, and a later prompt resumes the session.

import {
	BACKGROUND_CONTEXT,
	bool,
	contribute,
	type FacetHost,
	int,
	isChordError,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { openProcess, type RemoteExecutionEnv, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { inHome, type Launch, launchHere, withLoginPath } from "./acp/launch.ts";
import { ConversationRun, type Saved } from "./acp/run.ts";
import { Conversation, ConversationId } from "./contract.ts";
import { harnessesPlugin } from "./plugin.ts";
import { ConversationStore } from "./store.ts";

/** How often it is looked whether the session of a working conversation was archived. */
const ARCHIVED_MS = 3_000;

/** How often a streaming conversation is told to its readers. */
const TELL_MS = 100;

const Of = { conversation: ConversationId };

export const Runs = harnessesPlugin.local("runs", {
	version: 1,
	params: {},
	members: {
		/** Every conversation opened by a call since the plugin started, by id. */
		live: map(Conversation),
		/** Starts a turn; `turn` 0: one is under way. */
		prompt: method(obj({ ...Of, workspace: WorkspaceId, text: str() }), obj({ turn: int() })),
		stop: method(obj(Of)),
		/** False: the question isn't asked now. */
		answer: method(obj({ ...Of, permission: str(), option: str() }), bool()),
		/** False: the setting isn't offered. */
		configure: method(obj({ ...Of, id: str(), value: str() }), bool()),
		/** Ends a conversation's process and forgets it. Safe to repeat. */
		close: method(obj(Of)),
	},
});

/** Starts programs on machine `machine` as `workspace` reaches it, over Pi's own connection to it. */
export const launchOn =
	(
		things: Parameters<typeof reachMachine>[0],
		keep: () => MachineKeep,
		workspace: WorkspaceId,
		machine: string,
	): Launch =>
	async (argv, cwd, { stdout, stderr }) => {
		const host = await reachMachine(things, keep(), workspace, machine as never, BACKGROUND_CONTEXT);
		if (host === undefined) throw new Error("the machine can't be reached here");
		if (host.platform !== "posix") throw new Error("harnesses run on macOS and Linux machines only");
		const { connection } = host.env as Partial<RemoteExecutionEnv>;
		if (connection === undefined) throw new Error("the machine starts no programs for Pi");
		const folder = inHome(cwd, host.home);
		const program = await openProcess(connection, {
			cwd: folder,
			argv: withLoginPath(argv),
			onStdout: stdout,
			onStderr: stderr,
		});
		return {
			folder,
			write: (data) => program.write(data),
			closeStdin: () => program.closeStdin(),
			close: () => program.close(),
			exited: program.exited.then((code) => `exit ${code}`),
		};
	};

export function serveRuns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Runs, (_params, self) => {
		const store = self.get(ConversationStore, {});
		const runtime = self.registry(ServerRuntime);
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		const live = self.writable<Readonly<Record<string, Conversation>>>({});
		const runs = new Map<ConversationId, ConversationRun>();
		const changed = new Set<ConversationId>();
		let ended = false;
		let telling: NodeJS.Timeout | undefined;
		/** The writes, one after another, so an older one never lands last. */
		let writes = Promise.resolve();

		const tell = () => {
			clearTimeout(telling);
			telling = undefined;
			if (ended) return;
			const next = { ...live.value };
			for (const id of changed) {
				const run = runs.get(id);
				if (run === undefined) delete next[id];
				else next[id] = run.now;
			}
			changed.clear();
			try {
				live.set(next);
			} catch (error) {
				// Its end comes a moment before `ended` says so: nobody reads it any more.
				if (!isChordError(error) || error.code !== "released") throw error;
			}
		};
		const touch = (id: ConversationId) => {
			changed.add(id);
			telling ??= setTimeout(tell, TELL_MS);
		};
		const keep = (conversation: ConversationId, saved: Saved) => {
			writes = writes
				.then(() =>
					runtime.value.host.root(async (ctx) => {
						await (await ctx.get(ConversationStore, {})).save({ conversation, saved }, ctx);
					}, BACKGROUND_CONTEXT),
				)
				.catch((error: unknown) => {
					if (!ended) reportError("harnesses: a conversation couldn't be saved", error, BACKGROUND_CONTEXT);
				});
		};
		/** Conversation `id`'s run, made from its row at the first call. */
		const runOf = async (id: ConversationId, ctx: Parameters<typeof store.rows.one.page>[2]) => {
			const saved = runs.has(id) ? undefined : (await store.rows.one.page({ conversation: id }, 1, ctx)).items[0];
			// Another call may have made it meanwhile.
			const running = runs.get(id);
			if (running !== undefined) return running;
			if (saved === undefined || ended) throw new Error(`harnesses: conversation ${id} is gone`);
			const run = new ConversationRun(saved, { changed: () => touch(id), keep: (next) => keep(id, next) });
			runs.set(id, run);
			return run;
		};
		/** Where each conversation's last turn was started from. */
		const places = new Map<ConversationId, WorkspaceId>();
		/** Ends what works on in a session that is archived or gone: nobody sees it there. */
		const looking = setInterval(() => {
			const busy = [...runs].filter(([, run]) => run.busy);
			const workspaces = [...new Set(busy.flatMap(([id]) => places.get(id) ?? []))];
			if (workspaces.length === 0) return;
			const look = async () => {
				const found = await things.archivedOf({ workspaces }, BACKGROUND_CONTEXT);
				const live = new Set(found.flatMap(({ workspace, archived }) => (archived ? [] : [workspace])));
				for (const [id, run] of busy) if (!live.has(places.get(id)!)) run.stop();
			};
			look().catch((error: unknown) => {
				if (!ended) reportError("harnesses: looking for archived sessions failed", error, BACKGROUND_CONTEXT);
			});
		}, ARCHIVED_MS);
		looking.unref();
		self.open(
			async () => null,
			() => {
				ended = true;
				clearInterval(looking);
				clearTimeout(telling);
				for (const run of runs.values()) run.close();
			},
		);
		return {
			// Cast: the rows are read-only here; Chord's map takes them as they are.
			live: self.derive([live], ([now]) => now as Record<string, Conversation>),
			prompt: async ({ conversation, workspace, text }, ctx) => {
				const run = await runOf(conversation, ctx);
				if (run.busy) return { turn: 0 };
				places.set(conversation, workspace);
				const { machine } = run.now;
				const { turn, done } = run.prompt(
					text,
					machine === "" ? launchHere : launchOn(things, () => machines.value, workspace, machine),
				);
				// Told before its row is written: the row alone reads as a turn that ended.
				tell();
				done.catch((error: unknown) => reportError("harnesses: a turn failed", error, BACKGROUND_CONTEXT));
				return { turn };
			},
			stop: async ({ conversation }) => {
				runs.get(conversation)?.stop();
				return null;
			},
			answer: async ({ conversation, permission, option }) =>
				runs.get(conversation)?.answer(permission, option) ?? false,
			configure: async ({ conversation, id, value }, ctx) => (await runOf(conversation, ctx)).configure(id, value),
			close: async ({ conversation }) => {
				runs.get(conversation)?.close();
				runs.delete(conversation);
				places.delete(conversation);
				touch(conversation);
				return null;
			},
		};
	});
	// Held for the plugin's life, so a turn goes on with nobody looking.
	contribute(host, harnessesPlugin.id("keep-runs"), (self) => {
		self.get(Runs, {});
	});
}
