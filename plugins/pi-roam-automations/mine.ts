// A person's automations, each call checked as that person: theirs, and those the agents of a session they may write to
// set for themselves, which they may change as they may write to that session.

import {
	type Admission,
	allow,
	type Ctx,
	constant,
	deny,
	epochNow,
	epochOf,
	type FacetHost,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { ConversationChoice, ROOT_MAIN, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { Engine } from "./engine.ts";
import { shownEvents } from "./events.ts";
import { readerOf, thereNow } from "./github.ts";
import { messages } from "./messages.ts";
import { type AutomationId, type AutomationRow, Mine, type Owner, type RunRow } from "./own.ts";
import { accessTo, checkCommand, isOwner, placed, placedCommand, placeOf, readsArchived } from "./rights.ts";
import { type AutomationRecord, AutomationStore, isSame, noAutomation, ownerOf, type RunRecord } from "./store.ts";
import { checkWhen, nextTimes, type When } from "./when.ts";

type Root = Ctx<PiRoamPrincipal>;

const NOT_PERSON: Admission<never> = deny("automations: people only");

/** How many of a draft's next runs are shown. */
const SHOWN = 3;

export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Mine,
		(_params, _principal, { person }, self) => {
			const store = self.get(AutomationStore, {});
			const engine = self.get(Engine, {});
			const runtime = self.registry(ServerRuntime);
			const me: Owner = { kind: "person", person };
			const asServer = <T>(ctx: Ctx<PiRoamPrincipal>, act: (root: Root) => Promise<T>) =>
				runtime.value.host.root(act, ctx);

			/** Whether this person may see and change `row`. */
			const isMine = async (row: AutomationRecord, root: Root) =>
				row.person === person || (row.person === "" && (await accessTo(me, row.session, root)).send);
			const mine = async (automation: AutomationId, root: Root): Promise<AutomationRecord> => {
				const row = await store.get({ automation }, root);
				if (row === null || !(await isMine(row, root))) throw noAutomation(automation);
				return row;
			};
			/**
			 * What is on GitHub now for `when`, if it is that; refused for anybody but an owner, whose `gh` it is read with.
			 */
			const thereFor = async (when: When, root: Root): Promise<{ there?: string[] }> => {
				if (when.kind !== "github") return {};
				if (!(await isOwner(person, root)))
					throw forbidden("automations: only this Pi's owner has GitHub start automations", {
						message: messages.message("ownerOnly"),
					});
				return { there: await thereNow(when, runtime.value, root) };
			};
			/** Run `run` as this person may read it: what its session said only with that session's Read. */
			const shown = async (run: RunRecord, root: Root): Promise<RunRow> => {
				const reads = run.session !== "" && (await accessTo(me, run.session, root)).read;
				// Its own session, archived: made for this person, by a run of theirs.
				const own = !reads && run.session !== "" && run.target.kind === "new" && run.person === person;
				const home = run.home !== "" ? run.home : run.target.kind === "new" ? run.target.place : undefined;
				const away = own && home !== undefined && (await readsArchived(me, run.session, home, root)) ? home : null;
				const read = reads || away !== null;
				return {
					run: run.run,
					state: run.state,
					why: run.why,
					detail: run.detail,
					cause: run.cause,
					events: shownEvents(run.events ?? []),
					dueAt: run.dueAt,
					at: run.at,
					endedAt: run.endedAt,
					session: read ? run.session : null,
					answer: read ? run.answer : "",
					model: run.model,
					skipped: run.skipped,
					checks: run.checks,
					result: run.result ?? null,
					tidy: run.tidy,
					left: run.left,
					away,
				};
			};
			/** Why `row` can't hear of GitHub now. */
			const troubleOf = async ({ automation, paused, when }: AutomationRecord, root: Root) => {
				const none = { kind: "", detail: "" } as const;
				if (when.kind !== "github" || paused !== "") return none;
				const reader = readerOf(runtime.value);
				if (reader !== "ready") return { kind: reader, detail: "" };
				return (await store.troubleOf({ automation }, root)) ?? none;
			};
			const rowOf = async (row: AutomationRecord, root: Root): Promise<AutomationRow> => {
				const last = await store.last({ automation: row.automation }, root);
				const trouble = await troubleOf(row, root);
				return {
					automation: row.automation,
					owner: ownerOf(row),
					name: row.name,
					task: row.task,
					when: row.when as When,
					target: row.target,
					archive: row.archive,
					command: row.command ?? null,
					nextAt: row.nextAt,
					paused: row.paused,
					trouble: trouble.kind,
					troubleDetail: trouble.detail,
					model: await modelOf(row, root).catch(() => null),
					last: last === null ? null : await shown(last, root),
				};
			};

			return {
				revision: store.revision,
				list: (_args, ctx) =>
					asServer(ctx, async (root) => {
						const own = await store.ofOwner({ owner: me }, root);
						const agents: AutomationRecord[] = [];
						for (const row of await store.ofAgents({}, root)) if (await isMine(row, root)) agents.push(row);
						return { automations: await Promise.all([...own, ...agents].map((row) => rowOf(row, root))) };
					}),
				runs: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						await mine(automation, root);
						const runs = await store.runsOf({ automation }, root);
						return { runs: await Promise.all(runs.map((run) => shown(run, root))) };
					}),
				make: ({ draft, request }, ctx) =>
					asServer(ctx, async (root) => {
						checkWhen(draft.when);
						const target = await placed(me, draft.target, root);
						const { name, task, when, archive } = draft;
						if (draft.command !== undefined) {
							if (request !== undefined) throw NOT_PROPOSED_COMMAND();
							checkFits(when);
						}
						const command =
							draft.command === undefined
								? {}
								: { command: await placedCommand(me, placeOf(target), draft.command, root) };
						// No agent proposes one: its card can't hold it, and neither can what comes of it.
						if (when.kind === "github" && request !== undefined) throw NOT_PROPOSED();
						const there = await thereFor(when, root);
						const row = await store.add(
							{
								owner: me,
								name,
								task,
								when,
								target,
								archive,
								...command,
								maker: "" as PersonId,
								request: request ?? "",
								...there,
								now: epochNow(),
							},
							root,
						);
						return { automation: row.automation };
					}),
				change: ({ automation, when, target, command, ...words }, ctx) =>
					asServer(ctx, async (root) => {
						const row = await mine(automation, root);
						if (when !== undefined) checkWhen(when);
						// A session's own is its agents', who may change it.
						if (when?.kind === "github" && row.person !== person) throw NOT_PROPOSED();
						// The same said again changes nothing, and asks nothing of GitHub.
						const there = when === undefined || isSame(when, row.when) ? {} : await thereFor(when, root);
						// Judged for the one it acts for: a session's own stays with that session.
						const at = target === undefined ? {} : { target: await placed(ownerOf(row), target, root) };
						const next = command === undefined ? row.command : command;
						if (next !== undefined && next !== null) {
							// A session's own is its agents', who run none.
							if (row.person !== person) throw NOT_PROPOSED_COMMAND();
							checkFits(when ?? (row.when as When));
						}
						const through = placeOf(at.target ?? row.target);
						const other = command !== undefined && !isSame(command, row.command ?? null);
						const run = !other ? {} : { command: command && (await placedCommand(me, through, command, root)) };
						// The one it has is judged again where it would run elsewhere.
						if (!other && at.target !== undefined && row.command !== undefined)
							await checkCommand(me, through, row.command.location.machine, root);
						await store.change(
							{
								automation,
								by: "person",
								now: epochNow(),
								...words,
								...there,
								...(when === undefined ? {} : { when }),
								...at,
								...run,
							},
							root,
						);
						return null;
					}),
				tryCommand: ({ target, command }, ctx) =>
					asServer(ctx, async (root) => {
						const at = placeOf(await placed(me, target, root));
						const own = await placedCommand(me, at, command, root);
						return engine.tryCommand({ person, at, command: own }, root);
					}),
				pause: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						await mine(automation, root);
						await store.pause({ automation, by: "person" }, root);
						return null;
					}),
				resume: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						const row = await mine(automation, root);
						// Refused here with why, not paused again at its next run.
						await placed(ownerOf(row), row.target, root);
						if (row.command !== undefined)
							await checkCommand(ownerOf(row), placeOf(row.target), row.command.location.machine, root);
						const there = await thereFor(row.when as When, root);
						await store.resume({ automation, by: "person", now: epochNow(), ...there }, root);
						return null;
					}),
				runNow: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						await mine(automation, root);
						const run = await store.claimNow({ automation, now: epochNow() }, root);
						await engine.carry({ run }, root);
						return { run };
					}),
				stop: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						await mine(automation, root);
						for (const { run } of await store.underWay({ automation }, root)) await engine.stop({ run }, root);
						return null;
					}),
				remove: ({ automation }, ctx) =>
					asServer(ctx, async (root) => {
						await mine(automation, root);
						// What its session does goes on: it is that session's by now.
						await store.remove({ automation, by: "person" }, root);
						return null;
					}),
				preview: async ({ when }) => {
					checkWhen(when);
					return { times: nextTimes(when, epochNow(), SHOWN).map(epochOf) };
				},
				github: (_args, ctx) =>
					asServer(ctx, async (root) => ({
						state: (await isOwner(person, root)) ? readerOf(runtime.value) : "notOwner",
					})),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
}

const NOT_PROPOSED = () =>
	forbidden("automations: only a person has GitHub start an automation, one of their own", {
		message: messages.message("ownOnly"),
	});

const NOT_PROPOSED_COMMAND = () =>
	forbidden("automations: only a person sets a command, in an automation they make themselves", {
		message: messages.message("ownCommand"),
	});

/** Refused unless a command goes with `when`: a single run and GitHub have their reason already. */
function checkFits(when: When): void {
	if (when.kind !== "clock" && when.kind !== "every")
		throw invalid("args", "automations: a command goes with a clock or an interval only", {
			message: messages.message("commandWhen"),
		});
}

/** The model `row`'s next run would use: its own, its place's default, or its session's. */
async function modelOf({ target }: AutomationRecord, root: Root): Promise<ModelChoice | null> {
	if (target.kind === "new") return target.model ?? (await nearestDefaults(target.place, root)).model;
	const things: Reference<typeof Things> = await root.get(Things, {});
	// Cast: a session is a workspace, by the same id.
	const [facts] = await things.factsOf({ rows: [target.session as unknown as WorkspaceId] }, root);
	if (facts === undefined) return null;
	const conversation = (facts.summary as SessionSummary | null)?.main ?? ROOT_MAIN;
	return (await root.get(ConversationChoice, { session: target.session, conversation })).model.value;
}
