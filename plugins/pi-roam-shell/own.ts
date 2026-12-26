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
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineAccess, MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { shellPlugin } from "./plugin.ts";

/** A command's name in its session, `cmd_1` and so on: never used twice there. */
export type CommandId = Brand<string, "edgardo.shell.command">;
export const CommandId = str<CommandId>({ min: 1, max: 40 });

export const COMMAND_MAX = 32_000;
export const CommandLine = str({ min: 1, max: COMMAND_MAX });

/** The most of its agents' commands that run in a session at once, and in the whole Pi. */
export const RUNNING_MAX = 8;
export const RUNNING_MAX_ALL = 64;

/** The ended ones a session keeps. */
export const ENDED_KEPT = 20;

/**
 * Why it ended: `""`, by itself; `person` and `agent`, stopped by one; `archived`, with its session; `lost`, nobody
 * knows how, as after the machine restarted; `notStarted`, it never ran.
 */
export const Why = oneOf("", "person", "agent", "archived", "lost", "notStarted");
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

/** A session's commands, for its own agents. */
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
		list: method(obj({}), obj({ commands: arr(AgentCommand) })),
		read: method(obj({ conversation: ConversationKey, id: CommandId, lines: Lines }), AgentRead),
		/** As `read`, once it ended or `ms` are over. */
		wait: method(
			obj({ conversation: ConversationKey, id: CommandId, lines: Lines, ms: int({ min: 0, max: LEG_MAX }) }),
			AgentRead,
		),
		write: method(obj({ id: CommandId, text: str({ max: COMMAND_MAX }), end: bool() })),
		stop: method(One, AgentCommand),
		restart: method(One, AgentCommand),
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
		list: method(obj({}), obj({ commands: arr(CommandRow) })),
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
		/** Those of `sessions` in which something runs, or ended and is still to be told. */
		among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)),
	},
});
