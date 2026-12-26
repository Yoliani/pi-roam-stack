// The commands of every session and how each stands, one store per Pi. It checks no caller and starts nothing
// (`engine.ts` does). A command's line and the end of its output are kept until it is removed: by a person, as the
// oldest of many that ended, or with its session.

import {
	arr,
	bool,
	EpochMs,
	epochOf,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	type KindName,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { type CommandId, ENDED_KEPT, RUNNING_MAX, RUNNING_MAX_ALL, SHELLS_MAX, Why } from "./own.ts";
import { shellPlugin } from "./plugin.ts";

const Id = str<CommandId>();

/** Whether its conversation is told that it ended: `off`, `wanted` once it ends, `due` now, `done`. */
export const Told = oneOf("off", "wanted", "due", "done");

const COMMAND = {
	session: SessionId,
	id: Id,
	command: str(),
	machine: str<MachineId>(),
	folder: str(),
	conversation: str<ConversationKey>(),
	running: bool(),
	/** How often it was started: a restart is another program under the same name. */
	start: int(),
	/** The machine's name for the terminal its program runs in; `""`: none. */
	kept: str(),
	/** Whether the machine may still hold that terminal: it is closed once what it printed is stored here. */
	held: bool(),
	machineKind: str<KindName>(),
	startedAt: EpochMs,
	endedAt: EpochMs,
	/** Its exit code; `""`: it runs, or nobody knows. */
	exit: str(),
};

const Commands = shellPlugin.table("commands", {
	version: 1,
	columns: { ...COMMAND, why: str(), told: str() },
	key: ["session", "id"],
	indexes: {
		by_session: ["session", "startedAt", "id"],
		by_running: ["running", "startedAt", "session", "id"],
		by_held: ["held", "startedAt", "session", "id"],
		by_told: ["told", "startedAt", "session", "id"],
	},
});

export const CommandRecord = obj({ ...COMMAND, why: Why, told: Told });
export type CommandRecord = Static<typeof CommandRecord>;

/** The end of what an ended command printed. */
const Outputs = shellPlugin.table("outputs", {
	version: 1,
	columns: { session: SessionId, id: Id, text: str(), isCut: bool() },
	key: ["session", "id"],
});

/** What a named shell is, beside its row among the commands. */
const Shells = shellPlugin.table("shells", {
	version: 1,
	columns: {
		session: SessionId,
		id: Id,
		name: str(),
		host: str(),
		/** The word it marks what it says itself with. */
		token: str(),
		/** The number of the command its sender waits for no more, and whom to tell of its end; `0`: none. */
		left: int(),
		leftBy: str<ConversationKey>(),
	},
	key: ["session", "id"],
});
export const ShellRecord = obj({
	session: SessionId,
	id: Id,
	name: str(),
	host: str(),
	token: str(),
	left: int(),
	leftBy: str<ConversationKey>(),
});
export type ShellRecord = Static<typeof ShellRecord>;

const Times = arr(EpochMs);
/** Of each session: the number of its next command, and when its agents were told of ended ones in the last day. */
const Sessions = shellPlugin.table("sessions", {
	version: 1,
	columns: { session: SessionId, next: int(), toldAt: json(Times, { version: 1 }) },
	key: ["session"],
});

const Key = obj({ session: SessionId, id: Id });
export const Printed = obj({ text: str(), isCut: bool() });

/** How often a session's agents are told of ended commands: so often in so many ms. */
export const LIMITS = [
	{ most: 5, within: 10 * 60_000 },
	{ most: 40, within: 24 * 60 * 60_000 },
] as const;

/** From when on one more message is allowed after those `sent`; `now` or before: at once. */
export function nextAllowed(sent: readonly number[], now: number): number {
	let at = now;
	for (const { most, within } of LIMITS) {
		// Later than now: the clock went back.
		const counted = sent.filter((each) => each > now - within && each <= now).sort((a, b) => a - b);
		if (counted.length >= most) at = Math.max(at, counted[counted.length - most]! + within);
	}
	return at;
}

export const CommandStore = shellPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		get: method(Key, union([CommandRecord, nul()])),
		ofSession: method(obj({ session: SessionId }), arr(CommandRecord)),
		/** Those that run, and those that ended whose terminal is still to be closed. */
		held: method(obj({}), arr(CommandRecord)),
		due: method(obj({}), arr(CommandRecord)),
		add: method(
			obj({
				session: SessionId,
				commands: arr(str()),
				machine: str<MachineId>(),
				machineKind: str<KindName>(),
				folder: str(),
				conversation: str<ConversationKey>(),
				tells: bool(),
				now: EpochMs,
			}),
			arr(CommandRecord),
		),
		/** A `bash` call that goes on in the background from now. */
		addMoved: method(
			obj({
				session: SessionId,
				command: str(),
				machine: str<MachineId>(),
				machineKind: str<KindName>(),
				folder: str(),
				conversation: str<ConversationKey>(),
				startedAt: EpochMs,
			}),
			CommandRecord,
		),
		/** Takes back one that didn't go on. */
		unmove: method(Key),
		shell: method(Key, union([ShellRecord, nul()])),
		addShell: method(
			obj({
				session: SessionId,
				name: str(),
				host: str(),
				token: str(),
				machine: str<MachineId>(),
				machineKind: str<KindName>(),
				folder: str(),
				conversation: str<ConversationKey>(),
				now: EpochMs,
			}),
			obj({ row: CommandRecord, shell: ShellRecord }),
		),
		leave: method(obj({ session: SessionId, id: Id, n: int(), by: str<ConversationKey>() })),
		/** Command `n` of a shell ended after its sender left: it stands among the commands, to be told of. */
		leftEnded: method(
			obj({
				session: SessionId,
				id: Id,
				n: int(),
				command: str(),
				startedAt: EpochMs,
				exit: str(),
				printed: Printed,
				now: EpochMs,
			}),
			bool(),
		),
		/** Has an ended one run again. */
		again: method(obj({ session: SessionId, id: Id, now: EpochMs }), CommandRecord),
		setKept: method(obj({ session: SessionId, id: Id, start: int(), kept: str() })),
		/** Its terminal is closed. */
		let: method(obj({ session: SessionId, id: Id, start: int() })),
		/** Ends start `start` of it, once; answers it as it is now. */
		end: method(
			obj({ session: SessionId, id: Id, start: int(), why: Why, exit: str(), printed: Printed, now: EpochMs }),
			union([CommandRecord, nul()]),
		),
		printed: method(Key, Printed),
		/** Its agents know how it ended: nothing is to be told. */
		known: method(Key),
		/** Takes the ended ones on to tell `session` of them, once; `next`: when it may, if not now. */
		telling: method(obj({ session: SessionId, now: EpochMs }), obj({ commands: arr(CommandRecord), next: EpochMs })),
		/** They could not be told: they are due again. */
		untold: method(obj({ session: SessionId, ids: arr(Id) })),
		remove: method(Key),
		forget: method(obj({ session: SessionId })),
	},
});

const PAGE = 500;
const NEVER = epochOf(0);
/** Casts: only this store writes the texts of these columns. */
const recordOf = (row: { readonly id: CommandId }) => row as CommandRecord;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CommandStore, (_params, self) => {
		const commands = self.table(Commands);
		const outputs = self.table(Outputs);
		const sessions = self.table(Sessions);
		const shells = self.table(Shells);
		// Index `by_session`: the newest first.
		const ofSession = async (tx: Tx, session: SessionId): Promise<CommandRecord[]> =>
			(
				await tx.page(
					commands,
					query(Commands)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.startedAt, "desc"),
					PAGE,
				)
			).items.map(recordOf);
		// Index `by_running`: few run, whatever the number of sessions.
		const running = async (tx: Tx): Promise<CommandRecord[]> =>
			(
				await tx.page(
					commands,
					query(Commands)
						.where((row) => eq(row.running, true))
						.orderBy((row) => row.startedAt, "asc"),
					PAGE,
				)
			).items.map(recordOf);
		// Index `by_told`.
		const due = async (tx: Tx): Promise<CommandRecord[]> =>
			(
				await tx.page(
					commands,
					query(Commands)
						.where((row) => eq(row.told, "due"))
						.orderBy((row) => row.startedAt, "asc"),
					PAGE,
				)
			).items.map(recordOf);
		const drop = (tx: Tx, { session, id }: Pick<CommandRecord, "session" | "id">) => {
			tx.delete(commands, { session, id });
			tx.delete(outputs, { session, id });
			tx.delete(shells, { session, id });
		};
		const checkRoom = (all: readonly CommandRecord[], session: SessionId, more: number) => {
			const here = all.filter((row) => row.session === session && !isShell(row.id)).length;
			if (here + more > RUNNING_MAX) throw tooMany(RUNNING_MAX, here);
			if (all.length + more > RUNNING_MAX_ALL) throw tooMany(RUNNING_MAX_ALL, all.length);
		};
		return {
			get: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					return row === undefined ? null : recordOf(row);
				}, ctx),
			ofSession: ({ session }, ctx) => self.tx((tx) => ofSession(tx, session), ctx),
			// Index `by_held`.
			held: (_args, ctx) =>
				self.tx(async (tx) => {
					const of = query(Commands)
						.where((row) => eq(row.held, true))
						.orderBy((row) => row.startedAt, "asc");
					return (await tx.page(commands, of, PAGE)).items.map(recordOf);
				}, ctx),
			due: (_args, ctx) => self.tx(due, ctx),
			add: ({ session, commands: lines, tells, now, ...where }, ctx) =>
				self.tx(async (tx) => {
					checkRoom(await running(tx), session, lines.length);
					const known = await tx.get(sessions, { session });
					const first = known?.next ?? 1;
					const old = (await ofSession(tx, session)).filter((row) => !row.running);
					const made = lines.map(
						(command, index): CommandRecord => ({
							session,
							id: `cmd_${first + index}` as CommandId,
							command,
							...where,
							running: true,
							start: 1,
							kept: "",
							held: true,
							// Apart, so that they stay in the order they were given in.
							startedAt: epochOf(now + index),
							endedAt: NEVER,
							exit: "",
							why: "",
							told: tells ? "wanted" : "off",
						}),
					);
					tx.put(sessions, { session, next: first + lines.length, toldAt: known?.toldAt ?? [] });
					for (const row of made) tx.put(commands, row);
					// One still to be told of stays until it was.
					for (const row of old.slice(ENDED_KEPT)) if (row.told !== "due" && !row.held) drop(tx, row);
					return made;
				}, ctx),
			addMoved: ({ session, ...of }, ctx) =>
				self.tx(async (tx) => {
					// Not counted: it runs already.
					const known = await tx.get(sessions, { session });
					const next = known?.next ?? 1;
					tx.put(sessions, { session, next: next + 1, toldAt: known?.toldAt ?? [] });
					const row: CommandRecord = {
						session,
						id: `bash_${next}` as CommandId,
						...of,
						running: true,
						start: 1,
						kept: "",
						held: true,
						endedAt: NEVER,
						exit: "",
						why: "",
						told: "wanted",
					};
					tx.put(commands, row);
					return row;
				}, ctx),
			unmove: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					drop(tx, { session, id });
					return null;
				}, ctx),
			shell: ({ session, id }, ctx) => self.tx(async (tx) => (await tx.get(shells, { session, id })) ?? null, ctx),
			addShell: ({ session, name, host: to, token, now, ...where }, ctx) =>
				self.tx(async (tx) => {
					const all = await running(tx);
					const open = all.filter((row) => row.session === session && isShell(row.id));
					if (open.length >= SHELLS_MAX) throw tooManyShells();
					if (all.length >= RUNNING_MAX_ALL) throw tooMany(RUNNING_MAX_ALL, all.length);
					for (const { id } of open)
						if ((await tx.get(shells, { session, id }))?.name === name)
							throw invalid("args", `shell: a shell named ${name} is open already: use it, or close it first`);
					const known = await tx.get(sessions, { session });
					const next = known?.next ?? 1;
					const id = `sh_${next}` as CommandId;
					tx.put(sessions, { session, next: next + 1, toldAt: known?.toldAt ?? [] });
					const row: CommandRecord = {
						session,
						id,
						command: to === "" ? name : `${name} (ssh ${to})`,
						...where,
						running: true,
						start: 1,
						kept: "",
						held: true,
						startedAt: now,
						endedAt: NEVER,
						exit: "",
						why: "",
						told: "off",
					};
					const shell = { session, id, name, host: to, token, left: 0, leftBy: where.conversation };
					tx.put(commands, row);
					tx.put(shells, shell);
					return { row, shell };
				}, ctx),
			leave: ({ session, id, n, by }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(shells, { session, id })) !== undefined)
						tx.update(shells, { session, id }, { left: n, leftBy: by });
					return null;
				}, ctx),
			leftEnded: ({ session, id, n, command, startedAt, exit, printed, now }, ctx) =>
				self.tx(async (tx) => {
					const shell = await tx.get(shells, { session, id });
					const row = await tx.get(commands, { session, id });
					if (shell === undefined || row === undefined || n === 0 || shell.left !== n) return false;
					const known = await tx.get(sessions, { session });
					const next = known?.next ?? 1;
					const sent = `sent_${next}` as CommandId;
					tx.put(sessions, { session, next: next + 1, toldAt: known?.toldAt ?? [] });
					tx.update(shells, { session, id }, { left: 0 });
					tx.put(commands, {
						...row,
						id: sent,
						command: `${shell.name}: ${command}`,
						conversation: shell.leftBy,
						running: false,
						held: false,
						kept: "",
						startedAt,
						endedAt: now,
						exit,
						why: exit === "" ? "lost" : "",
						told: "due",
					});
					tx.put(outputs, { session, id: sent, ...printed });
					return true;
				}, ctx),
			again: ({ session, id, now }, ctx) =>
				self.tx(async (tx) => {
					const all = await running(tx);
					const row = await tx.get(commands, { session, id });
					if (row === undefined) throw noCommand(id);
					if (row.running) throw runsStill(id);
					checkRoom(all, session, 1);
					const next = {
						...recordOf(row),
						running: true,
						start: row.start + 1,
						kept: "",
						held: true,
						startedAt: now,
						endedAt: NEVER,
						exit: "",
						why: "" as const,
						told: row.told === "off" ? ("off" as const) : ("wanted" as const),
					};
					tx.put(commands, next);
					tx.delete(outputs, { session, id });
					return next;
				}, ctx),
			setKept: ({ session, id, start, kept }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					if (row?.start === start) tx.update(commands, { session, id }, { kept });
					return null;
				}, ctx),
			let: ({ session, id, start }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					if (row?.start === start) tx.update(commands, { session, id }, { held: false, kept: "" });
					return null;
				}, ctx),
			end: ({ session, id, start, why, exit, printed, now }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					if (row === undefined) return null;
					if (!row.running || row.start !== start) return recordOf(row);
					// What its own agent stopped, it knows of.
					const toldOf = ["agent", "archived", "notStarted"].includes(why) ? "done" : "due";
					const told = row.told === "wanted" ? toldOf : row.told;
					const next = { ...recordOf(row), running: false, endedAt: now, why, exit, told: told as "due" };
					tx.put(commands, next);
					tx.put(outputs, { session, id, ...printed });
					return next;
				}, ctx),
			printed: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(outputs, { session, id });
					return { text: row?.text ?? "", isCut: row?.isCut ?? false };
				}, ctx),
			known: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					if (row?.told === "due") tx.update(commands, { session, id }, { told: "done" });
					return null;
				}, ctx),
			telling: ({ session, now }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(sessions, { session });
					const mine = (await due(tx)).filter((row) => row.session === session);
					const sent = known?.toldAt ?? [];
					const next = epochOf(nextAllowed(sent, now));
					if (mine.length === 0 || next > now) return { commands: [], next };
					const day = LIMITS[1].within;
					const toldAt = [...sent.filter((at) => at > now - day && at <= now), now];
					tx.put(sessions, { session, next: known?.next ?? 1, toldAt });
					for (const { id } of mine) tx.update(commands, { session, id }, { told: "done" });
					return { commands: mine, next };
				}, ctx),
			untold: ({ session, ids }, ctx) =>
				self.tx(async (tx) => {
					for (const id of ids) {
						const row = await tx.get(commands, { session, id });
						if (row?.told === "done" && !row.running) tx.update(commands, { session, id }, { told: "due" });
					}
					return null;
				}, ctx),
			remove: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(commands, { session, id });
					if (row?.running === true) throw runsStill(id);
					drop(tx, { session, id });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					for (const row of await ofSession(tx, session)) drop(tx, row);
					tx.delete(sessions, { session });
					return null;
				}, ctx),
		};
	});
}

export const isShell = (id: string): boolean => id.startsWith("sh_");
/** Whether it was a call of Pi's `bash`: its session's worker runs it, not a terminal. */
export const isMoved = (id: string): boolean => id.startsWith("bash_");
/** Whether it runs in a terminal of its own, and can be started again there. */
export const isCommand = (id: string): boolean => id.startsWith("cmd_");

export const noCommand = (id: string) =>
	invalid("args", `shell: there is no ${id} in this session; list shows what there is`, {
		message: messages.message("noCommand"),
	});

export const hasEnded = (id: string) =>
	invalid("args", `shell: ${id} has ended`, { message: messages.message("hasEnded") });

const runsStill = (id: string) =>
	invalid("args", `shell: ${id} still runs: stop it first`, { message: messages.message("runsStill") });

const tooManyShells = () =>
	invalid("args", `shell: ${SHELLS_MAX} shells are open in this session: close one first`, {
		message: messages.message("tooManyShells", SHELLS_MAX),
	});

const tooMany = (most: number, now: number) =>
	invalid("args", `shell: at most ${most} may run at once here, and ${now} do: stop one first`, {
		message: messages.message("tooMany", most),
	});
