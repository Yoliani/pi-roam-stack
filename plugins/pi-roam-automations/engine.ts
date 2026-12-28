// What makes automations run, for as long as the server does: it claims what is due (`store.claimDue`), and carries each
// run to its end. Every step is stored before the next, so after a restart each run goes on from where it was:
//
//   claimed   nothing done yet: it goes on
//   checking  its command was started: it is looked for, and not started again (`commands.ts`)
//   making    its session was being made. Whether it was is not known, so it isn't made again: the run failed
//   sending   its task may have arrived: sent again under the same id, a conversation takes it once
//   working   it is only looked at
//
// A run with a command starts its agent only where that gives a reason (`store.checked`).
//
// Then its session is archived, if it made one (`tidy`): due once, taken on once (`store.archiving`), and left as it is
// wherever that isn't plainly right.
//
// How a run stands is read where it happens, never kept beside it: first from the session's row facts, which the server
// has in memory, and only when these say that something ended from its transcript (`run-reader.ts`), so a session at rest
// is not started again and again.

import {
	type Context,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	invalid,
	method,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	sessionOf,
	str,
	until,
	untilAborted,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import {
	ROOT_MAIN,
	SessionControl,
	SessionPresence,
	type SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { checkText, endOf, isReason, printOf, reasonText } from "./checks.ts";
import { type On, runCommand } from "./commands.ts";
import { onWorker } from "./control.ts";
import { happenedText } from "./events.ts";
import { messages } from "./messages.ts";
import {
	GITHUB_RUNS_MAX,
	type Left,
	type Lost,
	NEW_SESSIONS_MAX,
	type Paused,
	RunEntry,
	type RunId,
	RunReader,
	type RunWhy,
	type Seen,
	Tried,
} from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { archivesFrom, isOwner, lostAt, placeOf } from "./rights.ts";
import { AutomationStore, ownerOf, type RunRecord, StoredCommand } from "./store.ts";
import { NEVER } from "./when.ts";

export const Engine = automationsPlugin.local("engine", {
	version: 2,
	params: {},
	members: {
		/** Looks for what is due now. */
		look: method(obj({})),
		/** Carries run `run`, just claimed. */
		carry: method(obj({ run: str<RunId>() })),
		/** Ends run `run`, and stops what its session does for it. */
		stop: method(obj({ run: str<RunId>() })),
		/** Runs `command` once for `person`, who may do that at `at`; one at a time for each. Nothing of it is kept. */
		tryCommand: method(obj({ person: str<PersonId>(), at: str<WorkspaceId>(), command: StoredCommand }), Tried),
	},
});

/**
 * The longest a timer waits before the clock is looked at again, in ms: a timer stands still while the computer sleeps,
 * so one set for the morning would come that much late.
 */
const TIMER_MAX = 30_000;

/** The wait while a single run is due but its last run still goes on, in ms. */
const BUSY = 5_000;

/** The waits before each look at what was lost, in ms: a plugin or a machine just loading is no lost access. */
const LOOKS = [0, 1_000, 4_000];

/** One more, before a model or a machine counts as gone: after a start these come later. */
const LAST_LOOK = 10_000;

/** The waits between two looks at a run, in ms; the last one from then on. */
const PACE = [500, 1_000, 1_000, 2_000, 2_000, 3_000];

/** How long a run whose session shows nothing of it may stay so, in ms. */
const QUIET_MAX = 60_000;

/**
 * How long a run that waited must have rested before its answer counts, in ms: a person's reply reaches the session a
 * moment after the question closed, and until then only what was said before it is there.
 */
const REPLY_MAX = 20_000;

/** How long until a waiting run is read again though its session's row shows no change, in ms. */
const WAITING_LOOK = 30 * 60_000;

/** How long a session rests before it is archived, and how long until another look while somebody has it open, in ms. */
const SETTLE = 3_000;
const READING = 15_000;

/** The most commands that run at once: the others wait. */
const AT_ONCE = 8;

/** The waits before each look at whether a session is at rest, in ms. */
const RESTS = [0, 3_000, 10_000];

type End = {
	readonly state: "done" | "failed" | "stopped";
	readonly why?: RunWhy;
	readonly detail?: string;
	readonly answer?: string;
	readonly model?: string;
	readonly pause?: Paused;
};

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Engine, (_params, self) => {
		const store = self.get(AutomationStore, {});
		const runtime = self.registry(ServerRuntime);
		const keep = self.registry(MachineConnections);
		const carried = new Set<RunId>();
		/** Who tries a command now, by its id. */
		const trying = new Map<string, PersonId>();
		const turns = new Turns(AT_ONCE);
		let life: Context | undefined;
		const timer = self.open(
			async () => ({ handle: undefined as ReturnType<typeof setTimeout> | undefined }),
			(slot) => clearTimeout(slot.handle),
		);

		const asServer = <T>(act: (root: Ctx<PiRoamPrincipal>) => Promise<T>, context: Context) =>
			runtime.value.host.root(act, context);

		const end = ({ run }: RunRecord, { state, ...more }: End, context: Context) =>
			store.end(
				{ run, state, why: "", detail: "", answer: "", model: "", pause: "", ...more, now: epochNow() },
				context,
			);

		/** What keeps `run` from its target, looked at more than once before it counts. */
		const lost = async (run: RunRecord, context: Context): Promise<"" | Lost> => {
			const of = await store.get({ automation: run.automation }, context);
			if (of === null) return "";
			// Set by the owner alone, and it is only theirs while they are.
			if (of.when.kind === "github" && !(await asServer((root) => isOwner(of.person, root), context)))
				return "notOwner";
			let found: "" | Lost = "";
			for (const wait of LOOKS) {
				await pause(wait, context);
				found = await asServer((root) => lostAt(ownerOf(of), run.target, root, run.command), context);
				if (found === "") return "";
			}
			if (found !== "modelGone" && found !== "machineAccess" && found !== "commandAccess") return found;
			await pause(LAST_LOOK, context);
			return asServer((root) => lostAt(ownerOf(of), run.target, root, run.command), context);
		};

		const on = (context: Context): On => ({
			keep: () => keep.value,
			asServer: (act) => asServer(act, context),
			isLive: async (id) =>
				// Cast: any text; one that is no run's finds none.
				trying.has(id) || (await store.run({ run: id as RunId }, context))?.state === "checking",
		});

		/** Runs the command of `run`, with its person's rights of now, or finds it `again`; what comes of it is stored. */
		const check = async (run: RunRecord, again: boolean, context: Context): Promise<void> => {
			const command = run.command!;
			// One found again runs already.
			const done = again ? () => {} : await turns.take(context);
			try {
				const why = again ? "" : await lost(run, context);
				if (why !== "") return void (await end(run, { state: "failed", why, pause: why }, context));
				const startedAt = again ? run.checkedAt : epochNow();
				if (!again && !(await store.checking({ run: run.run, now: epochNow() }, context))) return;
				const { ran, close } = await runCommand(
					on(context),
					{
						id: run.run,
						command,
						at: placeOf(run.target),
						startedAt,
						again,
						outlives: true,
						isWanted: () => isOpenStill(run, context),
					},
					context,
				);
				const now = epochNow();
				if (ran?.kind === "ran") {
					const { result, output } = ran;
					await store.checked({ run: run.run, result, output, now }, context);
				} else if (ran !== undefined)
					await store.missed({ run: run.run, why: ran.why, detail: ran.detail, now }, context);
				await close();
			} finally {
				done();
			}
		};

		/** From the claim to a session with a conversation to send to. */
		const start = async (run: RunRecord, context: Context): Promise<void> => {
			const why = await lost(run, context);
			if (why !== "") return void (await end(run, { state: "failed", why, pause: why }, context));
			const { target } = run;
			if (target.kind === "session") {
				const { session } = target;
				// The main conversation of now: sent again after a restart, it goes to the same one.
				const conversation = await asServer(async (root) => {
					const [facts] = await (await root.get(Things, {})).factsOf(
						{ rows: [session as unknown as WorkspaceId] },
						root,
					);
					return (facts?.summary as SessionSummary | null | undefined)?.main ?? ROOT_MAIN;
				}, context);
				await store.sending({ run: run.run, session, conversation, born: false, now: epochNow() }, context);
				return;
			}
			if (!(await store.making({ run: run.run, now: epochNow(), max: NEW_SESSIONS_MAX }, context)))
				return void (await end(run, { state: "failed", why: "limit", pause: "limit" }, context));
			let made: WorkspaceId;
			try {
				made = await asServer(async (root) => {
					const { place, location, model } = target;
					const input = { ...(location === null ? {} : { location }), ...(model === null ? {} : { model }) };
					// As the person: its machine and model are checked for them once more in the make's own commit.
					const by = { kind: "person", person: run.person } as const;
					const things = await root.get(Things, {});
					return (
						await makeWorkspace(things, SessionWorkspace, { workspace: place, name: run.name, input, by }, root)
					).workspace;
				}, context);
			} catch (error) {
				// The server closes: whether it was made is not known, and the next start says so.
				if (context.abortSignal?.aborted === true) throw error;
				return void (await end(run, { state: "failed", why: "notMade", detail: wordsOf(error) }, context));
			}
			await store.sending(
				{ run: run.run, session: sessionOf(made), conversation: ROOT_MAIN, born: true, now: epochNow() },
				context,
			);
		};

		const isOpenStill = async ({ run }: RunRecord, context: Context): Promise<boolean> =>
			(await store.run({ run }, context))?.open === true;

		const send = async (run: RunRecord, context: Context): Promise<void> => {
			// A session it made is its own: only a session woken may have been closed to it meanwhile.
			const why = run.target.kind === "session" ? await lost(run, context) : "";
			if (why !== "") return void (await end(run, { state: "failed", why, pause: why }, context));
			const isLast = (await store.get({ automation: run.automation }, context))?.paused === "often";
			try {
				await onWorker(runtime.value.host, SessionControl, { session: run.session }, context, (control, root) =>
					isOpenStill(run, root).then((goes) => {
						// Stopped or removed while its session's worker started: it isn't sent any more.
						if (!goes) return null;
						return control.send(
							{
								conversation: run.conversation,
								text: taskText(run, isLast),
								author: { kind: "plugin", plugin: automationsPlugin.name, name: run.name },
								entry: { kind: RunEntry.kind, data: { run: run.run, task: run.task } },
								requestId: run.run,
								whenBusy: "followUp",
							},
							root,
						);
					}),
				);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				return void (await end(run, { state: "failed", why: "notReached", detail: wordsOf(error) }, context));
			}
			await store.going({ run: run.run, state: "working", answer: "", model: "" }, context);
			// Stopped while its task was on the way: it isn't to begin.
			const now = await store.run({ run: run.run }, context);
			if (now?.open !== true) await halt(run, context);
		};

		const lookAt = (run: RunRecord, context: Context): Promise<Seen> =>
			onWorker(runtime.value.host, RunReader, { session: run.session }, context, (reader, root) =>
				reader.look({ conversation: run.conversation, run: run.run, since: run.sentAt }, root),
			);

		/** Stops what `run`'s session does, unless that is somebody else's work. */
		const halt = async (run: RunRecord, context: Context): Promise<void> => {
			const { state } = await lookAt(run, context);
			if (state !== "working" && state !== "waiting") return;
			await onWorker(runtime.value.host, SessionControl, { session: run.session }, context, (control, root) =>
				control.stop({ conversation: run.conversation }, root),
			);
		};

		/** What session `run.session`'s row says: `undefined`: it is archived or gone. */
		const factsOf = (run: RunRecord, context: Context) =>
			asServer(
				async (root) =>
					(await (await root.get(Things, {})).factsOf({ rows: [run.session as unknown as WorkspaceId] }, root))[0],
				context,
			);

		/** Looks at `run` until it ended. */
		const follow = async (run: RunRecord, context: Context): Promise<void> => {
			let quietSince: number | undefined;
			let repliedAt: number | undefined;
			let shown = "";
			let readAt = 0;
			for (let turn = 0; ; turn++) {
				await pause(PACE[Math.min(turn, PACE.length - 1)]!, context);
				const now = await store.run({ run: run.run }, context);
				if (now === null || !now.open) return;
				const facts = await factsOf(run, context);
				if (facts === undefined) return void (await end(run, { state: "stopped", why: "sessionGone" }, context));
				const row = JSON.stringify([facts.attention, facts.touchedAt, facts.summary]);
				if (now.state === "waiting" && row === shown && Date.now() - readAt < WAITING_LOOK) continue;
				let seen: Seen;
				try {
					seen = await lookAt(run, context);
				} catch (error) {
					if (context.abortSignal?.aborted === true) throw error;
					// Its worker can't be asked now: the run may well go on.
					quietSince ??= Date.now();
					if (Date.now() - quietSince < QUIET_MAX) continue;
					return void (await end(run, { state: "failed", why: "notReached", detail: wordsOf(error) }, context));
				}
				shown = row;
				readAt = Date.now();
				const { answer, model } = seen;
				if (seen.state !== "absent" && seen.state !== "quiet") quietSince = undefined;
				switch (seen.state) {
					case "queued":
						continue;
					case "working":
					case "waiting":
						repliedAt = undefined;
						if (now.state !== seen.state || now.answer !== answer || now.model !== model)
							await store.going({ run: run.run, state: seen.state, answer, model }, context);
						continue;
					case "answered":
						// Its subagents still work, and it goes on when they report.
						if (run.target.kind === "new" && !seen.movedOn && facts.attention === "working") continue;
						if (now.state === "waiting") {
							repliedAt ??= Date.now();
							// Read again, though the session's row stays as it is.
							shown = "";
							if (Date.now() - repliedAt < REPLY_MAX) continue;
						}
						return void (await end(run, { state: "done", answer, model }, context));
					case "stopped":
						return void (await end(run, { state: "stopped", answer, model }, context));
					case "failed": {
						const why = seen.reason === "no_model" ? "noModel" : "model";
						const detail = seen.detail === "" ? seen.reason : seen.detail;
						// The next would find no model either.
						const pause = why === "noModel" ? "modelGone" : "";
						return void (await end(run, { state: "failed", why, detail, answer, model, pause }, context));
					}
					case "absent":
					case "quiet":
						// Just placed, it may not have begun.
						quietSince ??= Date.now();
						if (Date.now() - quietSince > QUIET_MAX)
							return void (await end(run, { state: "failed", why: "noAnswer", answer, model }, context));
				}
			}
		};

		const isArchived = async (run: RunRecord, context: Context): Promise<boolean> =>
			asServer(async (root) => {
				const things = await root.get(Things, {});
				const [at] = await things.archivedOf({ workspaces: [run.session as unknown as WorkspaceId] }, root);
				return at?.archived === true;
			}, context);

		/** Whether somebody has `run`'s session open. */
		const isOpened = (run: RunRecord, context: Context): Promise<boolean> =>
			asServer(async (root) => {
				const here = await root.get(SessionPresence, { session: run.session });
				return (await until(here.count, () => true, root)) > 0;
			}, context);

		/** Why `run`'s session is to be left; `""`: it is at rest. */
		const unrest = async (run: RunRecord, context: Context): Promise<Left> => {
			let found: Left = "";
			// Its last run may only just be over: what works or is asked for the moment is looked at again.
			for (const wait of RESTS) {
				await pause(wait, context);
				const facts = await factsOf(run, context);
				// Archived or deleted by somebody meanwhile: nothing is left to do, or to say.
				if (facts === undefined) return "";
				found =
					facts.attention === "none"
						? (
								await onWorker(
									runtime.value.host,
									RunReader,
									{ session: run.session },
									context,
									(reader, root) => reader.unrest({ conversation: run.conversation, run: run.run }, root),
								)
							).left
						: "busy";
				if (found !== "busy") break;
			}
			if (found !== "") return found;
			if (await store.wakes({ session: run.session }, context)) return "scheduled";
			return (await isOpened(run, context)) ? "open" : "";
		};

		/** Archives the session a done run made, once, with its person's rights; leaves it where in doubt. */
		const tidy = async (run: RunRecord, context: Context): Promise<void> => {
			const tidied = (tidy: "" | "archived" | "left", left: Left = "", home = "" as WorkspaceId) =>
				store.tidied({ run: run.run, tidy, left, home }, context);
			if (run.tidy === "archiving") {
				// Pi stopped in the middle: done or not, it isn't tried again. A person may have restored it since.
				return void ((await isArchived(run, context))
					? await tidied("archived")
					: await tidied("left", "interrupted"));
			}
			if (run.tidy !== "due") return;
			try {
				// Not from under somebody who reads it.
				for (let wait = SETTLE; ; wait = READING) {
					await pause(wait, context);
					if (!(await isOpened(run, context))) break;
					if ((await store.run({ run: run.run }, context))?.tidy !== "due") return;
				}
				if (!(await store.archiving({ run: run.run }, context))) return;
				const left = await unrest(run, context);
				if (left !== "") return void (await tidied("left", left));
				if ((await factsOf(run, context)) === undefined) return void (await tidied(""));
				const owner = { kind: "person", person: run.person } as const;
				const home = await asServer((root) => archivesFrom(owner, run.session, root), context);
				if (home === undefined) return void (await tidied("left", "denied"));
				await asServer(async (root) => {
					const place = withTicks(await root.get(Workspace, { workspace: home }), "move");
					if (place === undefined) throw new Error("automations: its place can't be reached");
					const session = run.session as unknown as WorkspaceId;
					await place.archiveWorkspace({ workspace: session, archived: true }, root);
				}, context);
				await tidied("archived", "", home);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				reportError(`automations: the session of run ${run.run} was not archived`, error, context);
				await store.archiving({ run: run.run }, context);
				await tidied("left", "failed");
			}
		};

		/** Carries run `id` to its end; `again`: after a restart. */
		const carry = async (id: RunId, again: boolean, context: Context): Promise<void> => {
			if (carried.has(id)) return;
			carried.add(id);
			try {
				let first = again;
				for (;;) {
					const run = await store.run({ run: id }, context);
					if (run === null) return;
					if (!run.open) return await tidy(run, context);
					if (run.state === "claimed" && run.command !== undefined && run.result === undefined)
						await check(run, false, context);
					else if (run.state === "claimed") await start(run, context);
					else if (run.state === "checking") {
						if (!first) throw new Error(`automations: the command of run ${id} is run twice`);
						await check(run, true, context);
					} else if (run.state === "making") {
						if (first) await end(run, { state: "failed", why: "interrupted" }, context);
						else throw new Error(`automations: run ${id} is being made twice`);
					} else if (run.state === "sending") await send(run, context);
					else await follow(run, context);
					first = false;
				}
			} catch (error) {
				if (context.abortSignal?.aborted === true) return;
				reportError(`automations: run ${id} could not be carried on`, error, context);
				const run = await store.run({ run: id }, context);
				if (run !== null) await end(run, { state: "failed", why: "notReached", detail: wordsOf(error) }, context);
			} finally {
				carried.delete(id);
			}
		};
		const carrySoon = (run: RunId, again: boolean, context: Context) =>
			void carry(run, again, context).catch((error) => {
				if (context.abortSignal?.aborted !== true) reportError(`automations: run ${run}`, error, context);
			});

		const arm = (soonest = 0) => {
			clearTimeout(timer.value.handle);
			const next = store.nextDue.value;
			if (life === undefined || next === NEVER) return;
			const wait = Math.min(Math.max(next - Date.now(), soonest), TIMER_MAX);
			timer.value.handle = setTimeout(() => void look(), wait);
		};
		let looking = Promise.resolve();
		const look = (): Promise<void> => {
			looking = looking.then(async () => {
				const context = life;
				if (context === undefined) return;
				try {
					const now = epochNow();
					const next = store.nextDue.value;
					if (next === NEVER || next > now) return arm();
					const { runs, waits } = await store.claimDue({ now }, context);
					for (const run of runs) carrySoon(run, false, context);
					arm(waits ? BUSY : 0);
				} catch (error) {
					if (context.abortSignal?.aborted === true) return;
					reportError("automations: what is due could not be started", error, context);
					arm(BUSY);
				}
			});
			return looking;
		};

		// An automation made, moved or paused moves the timer.
		self.on(store.nextDue, () => arm());
		self.onLive(async (ctx) => {
			life = ctx;
			for (const { run } of await store.open({}, ctx)) carrySoon(run, true, ctx);
			for (const run of await store.untidy({}, ctx)) carrySoon(run, true, ctx);
			await look();
			await untilAborted(ctx).finally(() => {
				life = undefined;
			});
		});
		return {
			look: async () => {
				await look();
				return null;
			},
			carry: async ({ run }) => {
				if (life !== undefined) carrySoon(run, false, life);
				return null;
			},
			tryCommand: async ({ person, at, command }, ctx) => {
				if ([...trying.values()].includes(person))
					throw invalid("args", "automations: this person tries a command already", {
						message: messages.message("trying"),
					});
				const own = life;
				if (own === undefined) throw new Error("automations: the engine has not begun");
				const id = `try:${uuidv7()}`;
				trying.set(id, person);
				try {
					const asked = { id, command, at, startedAt: epochNow(), again: false, outlives: false };
					const { ran, close } = await runCommand(on(own), { ...asked, isWanted: async () => true }, ctx);
					await close();
					// Always: it is wanted to its end.
					if (ran?.kind !== "ran") {
						const { why, detail } = ran ?? { why: "checkLost" as const, detail: "" };
						return { why, detail, result: null, output: "", isCut: false, starts: null, print: "" };
					}
					const { text, isCut } = endOf(ran.output);
					const starts = command.wakes === "differs" ? null : isReason(command, ran, "");
					return {
						why: "",
						detail: "",
						result: ran.result,
						output: text,
						isCut,
						starts,
						print: printOf(ran.output),
					};
				} finally {
					trying.delete(id);
				}
			},
			stop: async ({ run }, ctx) => {
				const row = await store.run({ run }, ctx);
				if (row === null || !row.open) return null;
				if (row.state === "working" && (await lookAt(row, ctx)).state === "queued")
					// Its session's agent does somebody else's work first, and what waits there can't be taken back.
					throw invalid("args", "automations: this run waits behind other work in its session", {
						message: messages.message("queued"),
					});
				// Ended first: then nothing more is begun for it, whatever comes of the stop.
				await end(row, { state: "stopped" }, ctx);
				if (row.state === "working" || row.state === "waiting") await halt(row, ctx);
				return null;
			},
		};
	});
	contribute(host, automationsPlugin.id("engine-kept"), (self) => void self.get(Engine, {}));
}

/** What a run's agent reads (English: prompts are never translated); `isLast`: GitHub starts no more of it today. */
export function taskText(
	{ name, task, cause, dueAt, at, events = [], command, result, output, isCut }: RunRecord,
	isLast = false,
): string {
	const late = at - dueAt > 5 * 60_000 ? `, due at ${new Date(dueAt).toISOString()} but started late` : "";
	const why =
		cause === "hand"
			? "started by hand"
			: cause === "github"
				? "started by what happened on GitHub"
				: `started by its schedule${late}`;
	const checked = command === undefined || result === undefined ? undefined : { ...command, result };
	const reason = checked === undefined ? "" : `, ${reasonText(checked.wakes)},`;
	const happened =
		checked !== undefined
			? `\n\n${checkText(checked.result, { text: output, isCut })}`
			: events.length === 0
				? ""
				: `\n\n${happenedText(events)}`;
	const last = isLast
		? `\n\nGitHub started this automation ${GITHUB_RUNS_MAX} times within a day, so it is paused now. Tell the person that.`
		: "";
	return (
		`This is a run of the automation ${JSON.stringify(name)}, ${why}${reason} at ${new Date(at).toISOString()}. Nobody may be ` +
		"watching: do the task as far as you can alone, and ask a person only what you can't decide. Your final answer is " +
		`the run's result.${happened}${last}\n\n${happened === "" ? "" : "The task:\n\n"}${task}`
	);
}

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

/** So many turns at once; whoever comes later waits for one that ends. */
class Turns {
	#free: number;
	readonly #waiting: (() => void)[] = [];

	constructor(most: number) {
		this.#free = most;
	}

	/** Waits for a turn; the answer ends it. */
	async take(context: Context): Promise<() => void> {
		if (this.#free > 0) this.#free--;
		else {
			let next = () => {};
			const turn = new Promise<void>((done) => {
				next = done;
			});
			this.#waiting.push(next);
			await Promise.race([turn, untilAborted(context)]);
			context.abortSignal?.throwIfAborted();
		}
		return () => {
			const next = this.#waiting.shift();
			if (next === undefined) this.#free++;
			else next();
		};
	}
}

/** Waits `ms`; rejects when `context` ends. */
async function pause(ms: number, context: Context): Promise<void> {
	context.abortSignal?.throwIfAborted();
	if (ms === 0) return;
	let handle: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		new Promise((done) => {
			handle = setTimeout(done, ms);
		}),
		untilAborted(context),
	]).finally(() => clearTimeout(handle));
	context.abortSignal?.throwIfAborted();
}
