// What the plugin's own facets share: a command as it crosses the wire, and the server's objects that give them: to a
// session's agents (`AgentShell`), to the people in it (`SessionCommands`) and on a machine's Settings
// (`MachineCommands`).

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineAccess, MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { shellPlugin } from "./plugin.ts";

/**
 * A command's name in its session, never used twice there: `cmd_1`, one in the background; `sh_2`, a named shell;
 * `sent_3`, one sent to a shell that went on after its sender stopped waiting; `bash_4`, a call of Pi's `bash` that was moved.
 */
export type CommandId = Brand<string, "edgardo.shell.command">;
export const CommandId = str<CommandId>({ min: 1, max: 40 });

export const COMMAND_MAX = 32_000;
export const CommandLine = str({ min: 1, max: COMMAND_MAX });

/** The most of its agents' commands that run in a session at once, and in the whole Pi. */
export const RUNNING_MAX = 8;
export const RUNNING_MAX_ALL = 64;

/** The most named shells open in a session at once. */
export const SHELLS_MAX = 4;

/** The ended ones a session keeps. */
export const ENDED_KEPT = 20;

/**
 * Why it ended: `""`, by itself; `person` and `agent`, stopped by one; `archived`, with its session; `restarted`, a
 * moved `bash` call, as Pi ended; `lost`, nobody knows how, as after the machine restarted; `notStarted`, it never ran.
 */
export const Why = oneOf("", "person", "agent", "archived", "restarted", "lost", "notStarted");
export type Why = Static<typeof Why>;

const COMMAND = {
	id: CommandId,
	command: str(),
	folder: str(),
	running: bool(),
	why: Why,
	/** `null`: it runs, or nobody knows. */
	exitCode: union([int(), nul()]),
};

/** A command as an agent reads it. */
export const AgentCommand = obj({ ...COMMAND, seconds: int() });
export type AgentCommand = Static<typeof AgentCommand>;

/** One with the end of its output. */
export const AgentRead = obj({ ...COMMAND, seconds: int(), output: str(), isCut: bool() });
export type AgentRead = Static<typeof AgentRead>;

const One = obj({ id: CommandId });
export const LINES_MAX = 2_000;
const Lines = int({ min: 1, max: LINES_MAX });

/** How long one call to the server waits, in ms: the tool asks again until its own time is over. */
export const LEG_MAX = 25_000;

export const ShellName = str({ min: 1, max: 32, pattern: "^[A-Za-z0-9][A-Za-z0-9_.-]*$" });
/** A destination as ssh takes it; never one of its options. */
export const HostName = str({ min: 1, max: 255, pattern: "^[^-\\s][^\\s]*$" });

/** A named shell as an agent reads it; `host`: where ssh took it, `""`: this machine. */
export const AgentNamed = obj({
	name: str(),
	host: str(),
	folder: str(),
	/** The command it runs now; `""`: none, it takes the next. */
	busy: str(),
});
export type AgentNamed = Static<typeof AgentNamed>;

/** How a command sent to a shell stands. `closed`: the shell ended before it did. */
export const Sent = obj({
	n: int(),
	state: oneOf("done", "running", "closed"),
	exitCode: union([int(), nul()]),
	output: str(),
	isCut: bool(),
	folder: str(),
	seconds: int(),
});
export type Sent = Static<typeof Sent>;

const Named = { name: ShellName };
const Ms = int({ min: 0, max: LEG_MAX });

/** A `bash` call that an agent waits for, by its worker's name for it. */
export const CallId = str({ min: 1, max: 200 });
const Waiting = { call: CallId, command: str(), startedAt: EpochMs };
export const RunningCall = obj({ ...Waiting, conversation: ConversationKey, location: LocationInput });
export type RunningCall = Static<typeof RunningCall>;

/** What a worker tells of the calls it runs: those that take a while, all of them each time; and the moved ones. */
export const Report = obj({
	calls: arr(RunningCall),
	moved: arr(
		obj({
			id: CommandId,
			/** Where in all it printed `text` begins; `isWhole`: it is all that is kept, not what follows the last. */
			at: int(),
			text: str(),
			isWhole: bool(),
			ending: union([obj({ exit: str(), note: str() }), nul()]),
		}),
	),
});
export type Report = Static<typeof Report>;
/** `again`: their output is wanted whole; `gone`: nobody knows of them any more, so they are to be ended. */
export const Reply = obj({ again: arr(CommandId), gone: arr(CommandId) });
export type Reply = Static<typeof Reply>;

/** A session's commands and named shells, for its own agents. */
export const AgentShell = shellPlugin.remote("agent", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		start: method(
			obj({
				location: LocationInput,
				commands: arr(CommandLine, { min: 1, max: RUNNING_MAX }),
				/** Whether its conversation is told when one ends by itself. */
				tells: bool(),
				conversation: ConversationKey,
			}),
			obj({ commands: arr(AgentCommand) }),
		),
		list: method(obj({}), obj({ commands: arr(AgentCommand), shells: arr(AgentNamed) })),
		read: method(obj({ conversation: ConversationKey, id: CommandId, lines: Lines }), AgentRead),
		/** As `read`, once it ended or `ms` are over. */
		wait: method(
			obj({ conversation: ConversationKey, id: CommandId, lines: Lines, ms: int({ min: 0, max: LEG_MAX }) }),
			AgentRead,
		),
		write: method(obj({ id: CommandId, text: str({ max: COMMAND_MAX }), end: bool() })),
		stop: method(One, AgentCommand),
		restart: method(One, AgentCommand),
		open: method(
			obj({ ...Named, location: LocationInput, host: opt(HostName), conversation: ConversationKey }),
			AgentNamed,
		),
		/** Runs `command` in the shell and waits for it, for at most `ms`. */
		send: method(obj({ ...Named, command: CommandLine, ms: Ms }), Sent),
		/** Waits on for its command `n`; `leaves`: then no longer, and `conversation` is told once it ends. */
		look: method(obj({ ...Named, n: int(), ms: Ms, leaves: bool(), conversation: ConversationKey }), Sent),
		/** Interrupts its command `n`, whose sender was stopped. */
		interrupt: method(obj({ ...Named, n: int() })),
		close: method(obj(Named)),
		/** What this session's worker runs of Pi's `bash`. */
		report: method(Report, Reply),
	},
});

/** The named shell a row is of; `busy`: the command it runs, `""`: none. */
export const RowShell = obj({ name: str(), host: str(), busy: str() });

/** A session's moved `bash` calls, on its worker, which runs them: for the server alone. */
export const BashCalls = shellPlugin.remote("bash", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Has call `call` go on as `id`; `false`: it was over. */
		move: method(obj({ call: CallId, id: CommandId }), bool()),
		stop: method(One),
	},
});

/** A command as people see it; `access`: what they may do on its machine. */
export const CommandRow = obj({
	...COMMAND,
	session: SessionId,
	machine: MachineId,
	startedAt: EpochMs,
	/** `0`: it runs. */
	endedAt: EpochMs,
	/** Whether the machine can't be asked at the moment. */
	isAway: bool(),
	shell: union([RowShell, nul()]),
	access: MachineAccess,
});
export type CommandRow = Static<typeof CommandRow>;

/**
 * A session's commands, for the people in it. `revision` moves with every change, at most once a second for output; what
 * is shown is read again then. Reading a command's line and output needs See on its machine, the rest needs Use.
 */
export const SessionCommands = shellPlugin.remote("commands", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { revision: int() },
	methods: {
		/** Those that run first, then the newest first. */
		list: method(obj({}), obj({ commands: arr(CommandRow), waiting: arr(obj(Waiting)) })),
		/** Moves a `bash` call the agent waits for to the background. */
		move: method(obj({ call: CallId }), One),
		output: method(One, obj({ text: str(), isCut: bool() })),
		stop: method(One),
		restart: method(One),
		/** Forgets one that ended. */
		remove: method(One),
	},
});

/** What runs on a machine, whichever session started it, for people with Use there. */
export const MachineCommands = shellPlugin.remote("machine", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { revision: int() },
	methods: {
		list: method(obj({}), obj({ commands: arr(CommandRow) })),
		stop: method(obj({ session: SessionId, id: CommandId })),
	},
});

/** Which ended commands a message tells of, in its session's transcript. */
export type ToldCommand = { readonly id: string; readonly command: string; readonly why: Why; readonly exit: string };
export const ToldEntry = shellPlugin.entry<{ readonly commands: ToldCommand[] }>("ended");

/** For other plugins on this server that would archive a session (this repository's Tidy), by its name and version 1. */
export const Running = shellPlugin.local("running", {
	version: 1,
	params: {},
	members: {
		/** Those of `sessions` in which a command runs, or ended and is still to be told of; not for a shell at rest. */
		among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)),
	},
});
