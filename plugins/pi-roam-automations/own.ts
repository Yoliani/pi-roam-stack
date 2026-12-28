// What the plugin's own facets share: an automation and its runs as they cross the wire, and the two server objects that
// give them: a person's (`Mine`) and a session's agents' (`AgentAutomations`).

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { automationsPlugin } from "./plugin.ts";
import { TimedWhen, When } from "./when.ts";

export type AutomationId = Brand<string, "edgardo.automations.automation">;
export const AutomationId = str<AutomationId>({ min: 1, max: 64 });

export type RunId = Brand<string, "edgardo.automations.run">;
export const RunId = str<RunId>({ min: 1, max: 64 });

export const NAME_MAX = 100;
export const TASK_MAX = 20_000;

/**
 * The most automations a person has, those counted that agents set in sessions they made; and the most a session's
 * agents set for themselves.
 */
export const PERSON_MAX = 100;
export const SESSION_MAX = 10;

/** The most new sessions a person's automations start in 24 hours. */
export const NEW_SESSIONS_MAX = 20;

/** So many runs that GitHub started in 24 hours pause an automation. */
export const GITHUB_RUNS_MAX = 10;

/** How long ago something may have happened on GitHub for a run to come of it, in ms: 3 days. */
export const GITHUB_BACK = 3 * 24 * 60 * 60_000;

/** So many failed runs in a row pause an automation. */
export const FAILURES_MAX = 3;

/** The runs kept of each automation. */
export const RUNS_KEPT = 100;

export const Name = str({ min: 1, max: NAME_MAX });
export const Task = str({ min: 1, max: TASK_MAX });

/**
 * Where a run goes: into session `session`, or into a new session in place `place`. A `null` location or model is the
 * place's own, as its Session defaults say at each run.
 */
export const Target = union([
	obj({ kind: lit("session"), session: SessionId }),
	obj({
		kind: lit("new"),
		place: WorkspaceId,
		location: union([LocationChoiceInput, nul()]),
		model: union([ModelChoice, nul()]),
	}),
]);
export type Target = Static<typeof Target>;

/** The longest command, and the longest text looked for in what it prints. */
export const COMMAND_MAX = 4_000;
export const TEXT_MAX = 200;

/** How long a command may take, in seconds: the choices the form has, and the one it starts with. */
export const LIMITS = [10, 30, 60, 120, 300, 600] as const;
export const LIMIT = 60;

/** So many times in a row that its command could not be run pause an automation. */
export const CHECKS_MAX = 3;

/**
 * When a command starts the agent: it fails (an exit code other than 0, or its time was up), it succeeds, it prints
 * something else than the last time, or `text` is in what it prints.
 */
export const WakesIf = oneOf("fails", "succeeds", "differs", "shows");
export type WakesIf = Static<typeof WakesIf>;

/**
 * A command that is run first, on a machine and in a folder a person chose: a run whose command gives no reason to stays
 * without an agent.
 */
export const Command = obj({
	line: str({ min: 1, max: COMMAND_MAX }),
	location: LocationInput,
	wakes: WakesIf,
	/** For `shows`; `""` with the others. */
	text: str({ max: TEXT_MAX }),
	/** Its time limit. */
	seconds: int({ min: 1, max: LIMITS.at(-1)! }),
});
export type Command = Static<typeof Command>;

/** How a command ended; `exit`: `null` when its time was up. What it printed isn't here. */
export const CheckResult = obj({ exit: union([int(), nul()]), timedOut: bool(), seconds: int() });
export type CheckResult = Static<typeof CheckResult>;

/** What an automation is made from. */
const DRAFT = {
	name: Name,
	task: Task,
	target: Target,
	/** Whether the new sessions of its runs are archived once they are done; says nothing of a session it wakes. */
	archive: bool(),
};
export const Draft = obj({ ...DRAFT, when: When, command: opt(Command) });
export type Draft = Static<typeof Draft>;
/** What an agent may propose: nothing that waits for GitHub or runs a command. */
export const TimedDraft = obj({ name: Name, task: Task, when: TimedWhen, target: Target, archive: bool() });
export type TimedDraft = Static<typeof TimedDraft>;

/** Whom an automation acts for: the person who made it, or a session's agents, for that session alone. */
export const Owner = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
]);
export type Owner = Static<typeof Owner>;

/**
 * Why it doesn't run: `person`, someone paused it; `agent`, the session's agent paused its own; `failures`, too many runs in a row failed; `limit`, too many new
 * sessions in a day; `often`, GitHub started too many runs in a day; `repoGone`, its repository isn't there for the account; `checks`, its command could not be run too many times in a row; the others, what the one it acts for can't reach any more.
 */
export const LOST = [
	"sessionGone",
	"sessionArchived",
	"sessionAccess",
	"placeGone",
	"placeArchived",
	"placeAccess",
	"machineAccess",
	"modelGone",
	"notOwner",
	"commandAccess",
] as const;
export type Lost = (typeof LOST)[number];
export const Paused = oneOf("", "person", "agent", "failures", "limit", "often", "repoGone", "checks", ...LOST);
export type Paused = Static<typeof Paused>;

/**
 * How far a run is. `checking`: its command runs; `quiet`: that gave no reason to start the agent, and those that follow
 * one another are one run (`RunRow.checks`). `claimed`, `making` (its session), `sending` (its task) and `working` are under way; `waiting`: it
 * asked a person something; the others are its end.
 */
export const RunState = oneOf(
	"claimed",
	"checking",
	"making",
	"sending",
	"working",
	"waiting",
	"done",
	"failed",
	"stopped",
	"quiet",
);
export type RunState = Static<typeof RunState>;

/** Why a run ended as it did: `""` where its state says it all; the English `detail` goes with some. */
export const RunWhy = oneOf(
	"",
	...LOST,
	"limit",
	"interrupted",
	"notMade",
	"notReached",
	"noAnswer",
	"model",
	"noModel",
	// Of its command: `Unrun` in `checks.ts`.
	"noKeeping",
	"away",
	"noFolder",
	"notStarted",
	"tooMuch",
	"checkLost",
);
export type RunWhy = Static<typeof RunWhy>;

/**
 * What becomes of the session a done run made: `due`, to be archived; `archiving`, being looked at for that, once;
 * `archived`; or `left` as it is, for the reason `Left` gives. `""`: it stays, nothing is to be done.
 */
export const Tidy = oneOf("", "due", "archiving", "archived", "left");
export type Tidy = Static<typeof Tidy>;

/**
 * Why a session was left: `asks`, its answer or a request asks a person; `written`, somebody else wrote in it; `busy`,
 * something still runs in it; `scheduled`, something is to wake it; `open`, somebody has it open; `denied`, its person
 * may not archive there; `failed`, Pi refused; `terminal`, its agents used a terminal, which an archive closes with what runs in it; `interrupted`, Pi stopped in the middle of it.
 */
export const Left = oneOf(
	"",
	"asks",
	"written",
	"busy",
	"scheduled",
	"open",
	"denied",
	"failed",
	"interrupted",
	"terminal",
);
export type Left = Static<typeof Left>;

/** Something on GitHub that started a run: failed checks of one place, or a review asked for. */
export const RunEvent = obj({
	event: oneOf("checks", "review"),
	number: int(),
	/** The pull request's title, else the branch. */
	title: str(),
	names: arr(str()),
	by: str(),
	url: str(),
});
export type RunEvent = Static<typeof RunEvent>;

/** A run as its history shows it; `session` and `answer` only to a reader of that session. */
export const RunRow = obj({
	run: RunId,
	state: RunState,
	why: RunWhy,
	detail: str(),
	/** `time`: its time came; `hand`: someone asked for it; `github`: something happened there. */
	cause: oneOf("time", "hand", "github"),
	/** What happened on GitHub, by its place there; none for a run of another cause. */
	events: arr(RunEvent),
	/** When it was due; `at`: when it started. */
	dueAt: EpochMs,
	at: EpochMs,
	endedAt: EpochMs,
	session: union([SessionId, nul()]),
	answer: str(),
	/** The model that answered; `""` until one did. */
	model: str(),
	/** The runs that came due while it was under way, and were left out. */
	skipped: int(),
	tidy: Tidy,
	left: Left,
	/** For `quiet`: how many checks in a row it stands for, from `at` to `endedAt`; else `0`. */
	checks: int(),
	/** How its command ended, of several the last; `null`: it ran none, or that isn't known. */
	result: union([CheckResult, nul()]),
	/** The place its session is archived in, from where it can be restored; `null`: it isn't archived. */
	away: union([WorkspaceId, nul()]),
});
export type RunRow = Static<typeof RunRow>;

/** An automation as its reader sees it. */
export const AutomationRow = obj({
	automation: AutomationId,
	owner: Owner,
	name: str(),
	task: str(),
	when: When,
	target: Target,
	archive: bool(),
	command: union([Command, nul()]),
	/** `0`: none, a single run that is over. */
	nextAt: EpochMs,
	paused: Paused,
	/**
	 * For one that waits for GitHub: why it can't hear of it now, `""`: it can; and GitHub's own words with some.
	 */
	trouble: oneOf("", "noPlugin", "oldPlugin", "noGh", "signedOut", "limited", "gone", "noBranch", "failed"),
	troubleDetail: str(),
	/** The model its next run uses, as far as it is known: `null`, none is chosen there. */
	model: union([ModelChoice, nul()]),
	last: union([RunRow, nul()]),
});
export type AutomationRow = Static<typeof AutomationRow>;

const One = obj({ automation: AutomationId });

/**
 * Whether a person can have an automation wait for GitHub: only the Pi's owner, whose `gh` it is read with, and with a
 * Pull requests plugin that does.
 */
export const GitHubState = oneOf("ready", "notOwner", "noPlugin", "oldPlugin");
export type GitHubState = Static<typeof GitHubState>;

/**
 * What came of trying a command: `why` it could not be run (`RunWhy`), else its `result` and the end of what it printed,
 * which is kept nowhere. `starts`: whether that would start the agent; `null`: it depends on the run before.
 */
export const Tried = obj({
	why: RunWhy,
	detail: str(),
	result: union([CheckResult, nul()]),
	output: str(),
	isCut: bool(),
	starts: union([bool(), nul()]),
	/** The same for the same output. */
	print: str(),
});
export type Tried = Static<typeof Tried>;

/**
 * The automations of the person who holds it: theirs, and those the agents of a session they may write to set for
 * themselves. `revision` moves with every change of any; `list` and `runs` are read again then. Each call is checked as
 * that person.
 */
export const Mine = automationsPlugin.remote("mine", {
	version: 4,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { revision: int() },
	methods: {
		list: method(obj({}), obj({ automations: arr(AutomationRow) })),
		/** Its newest runs first. */
		runs: method(One, obj({ runs: arr(RunRow) })),
		/** Makes one; with `request`, the one an agent proposed in that request, once however often it is asked. */
		make: method(obj({ draft: Draft, request: opt(str<RequestId>({ min: 1, max: 200 })) }), One),
		/** Changes the fields given. */
		change: method(
			obj({
				automation: AutomationId,
				name: opt(Name),
				task: opt(Task),
				when: opt(When),
				target: opt(Target),
				archive: opt(bool()),
				/** `null`: it runs none any more. */
				command: opt(union([Command, nul()])),
			}),
		),
		/** Runs `command` once as an automation at `target` would, now, and starts no agent. */
		tryCommand: method(obj({ target: Target, command: Command }), Tried),
		pause: method(One),
		resume: method(One),
		/** Starts a run now, its next time kept; refused while one is under way. */
		runNow: method(One, obj({ run: RunId })),
		/** Stops the run under way, and what its session does for it. */
		stop: method(One),
		remove: method(One),
		/** The next runs a draft would have. */
		preview: method(obj({ when: When }), obj({ times: arr(EpochMs) })),
		/** Whether the form offers GitHub. */
		github: method(obj({}), obj({ state: GitHubState })),
	},
});

/** An automation as an agent reads it. */
export const AgentRow = obj({
	automation: AutomationId,
	name: str(),
	task: str(),
	when: str(),
	next: union([str(), nul()]),
	paused: Paused,
	lastRun: union([obj({ state: RunState, at: str(), why: str() }), nul()]),
});
export type AgentRow = Static<typeof AgentRow>;

/** The automations a session's agents set for that session, for its own worker. */
export const AgentAutomations = automationsPlugin.remote("agents", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		schedule: method(obj({ name: Name, task: Task, when: TimedWhen }), AgentRow),
		list: method(obj({}), obj({ automations: arr(AgentRow) })),
		change: method(
			obj({ automation: AutomationId, name: opt(Name), task: opt(Task), when: opt(TimedWhen) }),
			AgentRow,
		),
		pause: method(One, AgentRow),
		resume: method(One, AgentRow),
		remove: method(One),
		/** Checks a draft before a person is asked about it. */
		check: method(obj({ when: TimedWhen })),
	},
});

/** What became of a run, as its session's transcript says. */
export const Seen = obj({
	/**
	 * `absent`: its task isn't there and nothing runs; `queued`: it waits behind other work there; `quiet`: it is there,
	 * and nothing came of it.
	 */
	state: oneOf("absent", "queued", "quiet", "working", "waiting", "answered", "failed", "stopped"),
	answer: str(),
	reason: str(),
	detail: str(),
	model: str(),
	/** Whether somebody else's message follows its answer. */
	movedOn: bool(),
});
export type Seen = Static<typeof Seen>;

/** Reads what became of a run, on its session's worker, for the server alone. */
export const RunReader = automationsPlugin.remote("run-reader", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		look: method(obj({ conversation: ConversationKey, run: RunId, since: EpochMs }), Seen),
		/** Why the session of run `run`, which is done, is not at rest; `""`: it is. */
		unrest: method(obj({ conversation: ConversationKey, run: RunId }), obj({ left: Left })),
	},
});

/** A run's task in its session's transcript. */
export const RunEntry = automationsPlugin.entry<{ readonly run: string; readonly task: string }>("run");
