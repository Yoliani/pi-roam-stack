// One conversation's harness: its process, its session and the turn under way, which stays open while Pi asks for it in
// pieces. A piece ends where the harness starts a step (a tool call); the step tool (`step.ts`) shows that step until it
// is over, and Pi's next request goes on with the same turn. Knows nothing of Pi.
//
// A step is told once it says what it does: harnesses name a call first ("Terminal") and its command a moment later. One
// shown so far may have to let another be seen: a harness's own subagent works on while its commands ask. Such a step is
// passed, and told once more, as a new one, when it is over or asks itself.

import { randomUUID } from "node:crypto";
import type { ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { AcpError, AcpProcess, asList, asRecord, asText, CLIENT_VERSION, initialize, type Json } from "../acp/acp.ts";
import type { Launch } from "../acp/launch.ts";
import { changesOf, contentOf, rawOutputOf, terminalOf } from "../acp/told.ts";
import { HARNESSES, type HarnessId, levelOfMode } from "../harnesses.ts";
import { type Level, rankOf } from "../levels.ts";
import type { Field, Given as Filled } from "./contract.ts";
import {
	answerLead,
	fieldsOf,
	LEAD_NAME,
	type LeadAnswer,
	type LeadCall,
	leadServer,
	refused as notDone,
} from "./lead.ts";
import { isOurs, REFUSED, type Reported, runs, SCRIPT_CALLS, tellsOf } from "./lead-calls.ts";
import { type LeadHttp, openLeadHttp } from "./lead-http.ts";
import { groupsOf, levelOf, nearest, variantFor } from "./models.ts";
import { type Choice, type Command, type Known, type Limit, type Now, type PlanStep, UNKNOWN } from "./now.ts";
import { CAME_KIND, isAtWork, OWN_KIND } from "./own.ts";
import { modeIn, namesCaller, OwnAgents } from "./own-kept.ts";
import { type OwnNews, OwnReader, TELL_OWN } from "./own-reading.ts";
import {
	BY_ITSELF,
	commandsIn,
	contentFor,
	effortsIn,
	fieldsIn,
	knownIn,
	limitsIn,
	modelTakesPictures,
	normalSpeed,
	planIn,
	selectIn,
	speedNamed,
	type Usage,
	usageIn,
} from "./reading.ts";

/** What a harness asks before a step. */
export type Question = {
	/** A subagent of the harness's own asks. */
	readonly isOwns: boolean;
	/** All it says the step would do. */
	readonly detail: string;
	readonly options: readonly { readonly id: string; readonly name: string; readonly allows: boolean }[];
	settle(option: string | undefined): void;
	/** Where it asks for more than a yes: what, and the answer; `undefined`: none is given. */
	readonly form?: { readonly fields: readonly Field[]; fill(given: readonly Filled[] | undefined): void };
};

/** A tool call of the harness, as it told it so far. */
export type Step = {
	/** Its own, unlike the harness's for its call: a step passed is told again under another. */
	readonly key: string;
	readonly call: string;
	title: string;
	kind: string;
	file: string;
	status: string;
	input: unknown;
	changes: string;
	output: string;
	question: Question | undefined;
	/** A person was asked and said no. */
	refused: boolean;
	/** Its question was answered: a second one is asked in a step of its own. */
	asked: boolean;
	/** No longer shown: news of it make a new step. */
	passed: boolean;
	/** A call of ours (`lead.ts`), which Pi shows itself. */
	isLead: boolean;
	readonly since: number;
	news: number;
};

export type TurnEvent =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "thought"; readonly text: string }
	| { readonly kind: "step"; readonly step: Step }
	/** It asks Pi for something of `lead.ts` and waits for `answer`. */
	| { readonly kind: "lead"; readonly id: string; readonly call: LeadCall }
	/**
	 * `goesOn`: it ended its turn, but subagents of its own work on, and what it says once they are done still belongs here:
	 * another one follows. `why`: what ended it all, where it wasn't the harness itself.
	 */
	| { readonly kind: "done"; readonly reason: string; readonly goesOn: boolean; readonly why: string }
	| { readonly kind: "failed"; readonly error: Error };

/** A message given in the middle of a turn; `since`: what the harness had been told until then. */
type Given = {
	readonly since: number;
	readonly prompt: readonly Json[];
	is: "taken" | "left" | "unsure";
	told: Promise<void>;
};

/** A call of ours that waits for its answer. */
type Waiting = {
	/** The id of its message, which a taking back names. */
	readonly message: unknown;
	/** The harness's own call it belongs to; `""`: it didn't say. */
	readonly step: string;
	settle(answer: LeadAnswer): void;
};

/** The longest question a person is asked: what can't be read whole can't be allowed. */
export const DETAIL_MAX = 60_000;
/** The most of a step's output that is kept. */
const OUTPUT_MAX = 100_000;
/** How long a stopped turn may take to end before its process is ended. */
const STOP_MS = 10_000;
/** How long a process stays with nothing asked of it: its session is opened again by its id. */
const IDLE_MS = 60_000;
/** How many times that it stays while its own subagents work on after a turn. */
const IDLE_TIMES = 15;
/** How long nothing more is said or done, once its subagents are done, until its answer counts as whole. */
export const QUIET_MS = 20_000;
/** What Claude Code's adapter puts on the last update of a turn that it began by itself. */
const BY_ITSELF_MARK = "_claude/origin";
/** The longest words, and how many, that are known again when a harness repeats them. */
const REPEATED_MAX = 20_000;
const REPEATS = 20;
/** How long a call without news counts as told, and how long one without words is waited for. */
const TOLD_MS = 250;
const WORDLESS_MS = 2_000;
/** How long a step is shown before one that started meanwhile may be seen. */
const SHOWN_MS = 10_000;
/** How long a harness's word is waited for that it took a message in the middle of a turn. */
const STEER_MS = 5_000;
/** The same for a turn that is stopped: nobody should wait for that. */
const SOON_MS = 500;
/** How long a call over HTTP waits for the harness to tell of it: both come at once, on two ways. */
const REPORTED_MS = 5_000;
/** How long after it was lost what the chat may do is asked for again. */
const LOST_MS = 2_000;
/** How often what only time decides is looked at. */
const LOOK_MS = 100;

/** Calls the harness doesn't report the end of. */
const OVER = ["completed", "failed", "cancelled"];
export const isOver = ({ status }: Step): boolean => OVER.includes(status);

const isTold = (step: Step, now: number): boolean => {
	if (isOver(step) || step.question !== undefined || step.status === "in_progress") return true;
	const says = step.input !== undefined && JSON.stringify(step.input) !== "{}";
	return now - step.news > (says ? TOLD_MS : WORDLESS_MS);
};

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);

export class HarnessTurns {
	readonly harness: HarnessId;
	/** How much it was started to do without asking. */
	readonly level: Level;
	/** The level its mode was set for: `ask` where it refused the one asked for. */
	#held: Level;
	/** Why that isn't the level asked for, in the harness's words. */
	#refusal = "";
	/** Whether it may start others. */
	readonly leads: boolean;
	/** The server it gets for that, by an id only its process knows. */
	#leadId = "";
	/** Whether the harness runs on Pi's own machine, where it can reach a server of ours. */
	isHere = false;
	/** That server, for a harness that takes none over its connection, and the calls of the chat's own agent it told. */
	#leadHttp: LeadHttp | undefined;
	readonly #reported = new Map<string, Reported>();
	/** It ended its turn while subagents of its own work, and this one stays open for what it says then. */
	#lingers = false;
	#quiet: NodeJS.Timeout | undefined;
	/** How many of them ended, and whether it said something, since it last told an end of its own. */
	#lateEnds = 0;
	#lateWords = false;
	/** One of them ended, and it said and did nothing since: it still will. */
	#isUnheard = false;
	/** Those that worked on after a turn, and whether it owes an answer to the end of one. */
	readonly #behind = new Set<string>();
	#isOwed = false;
	#look: NodeJS.Timeout | undefined;
	/** Its messages of this turn: their ids, those that were whole when it ended its turn, and their words. */
	readonly #messages = new Set<string>();
	readonly #whole = new Set<string>();
	#words: string[] = [];
	/** The one it says now; `held`: words that so far only repeat an earlier one. */
	#message = { id: "", text: "", held: "" };
	readonly #leading = new Map<string, Waiting>();
	/** The harness's own calls that are calls of ours. */
	readonly #leadSteps = new Set<string>();
	readonly #folder: string;
	readonly #launch: Launch;
	#process: AcpProcess | undefined;
	#session = "";
	/** The one it is asked to open again. */
	#opening = "";
	#running = false;
	/** How many turns it had. */
	count = 0;
	#cancelled = false;
	#events: TurnEvent[] = [];
	/** The newest step of each of the harness's calls, by the call's id; every step, by its key. */
	readonly #newest = new Map<string, Step>();
	readonly #steps = new Map<string, Step>();
	readonly #wakes = new Set<() => void>();
	#given: Given[] = [];
	#ended: Promise<void> = Promise.resolve();
	#over: () => void = () => {};
	/** Its settings as it last told them, and what it says it can do. */
	#options: unknown;
	#can: { readonly steers: boolean; readonly pictures: boolean; readonly limits: boolean } = {
		steers: false,
		pictures: false,
		limits: false,
	};
	/** What it told of itself; `changed` hears of news. */
	commands: readonly Command[] = [];
	limits: readonly Limit[] = [];
	plan: readonly PlanStep[] = [];
	usage: Usage | undefined;
	changed: () => void = () => {};
	/** Tells its news now; done once they are kept. */
	tell: () => Promise<void> = async () => {};
	/** Whether it answers with the model it has by itself. */
	isByItself = true;
	/** The chat it works in, as the page names it. */
	chat = "";
	/** Its own subagents. */
	readonly own = new OwnAgents();
	/** Stores what is new of them now; done once it is kept. */
	keepOwn: () => Promise<void> = async () => {};
	readonly #reader: OwnReader;
	/** The mode each of them says it works in, by the harness's id for it. */
	readonly #ownModes = new Map<string, string>();
	/** Those that were told to stop: when they began the work that is to end, and what ends the harness if they go on. */
	readonly #ownStops = new Map<string, { readonly since: number; readonly late: NodeJS.Timeout }>();
	/** Resolves with why nothing may work on, once a person lets the chat do less; heard while some work after a turn. */
	lessAllowed: (signal: AbortSignal) => Promise<string> = () => new Promise(() => {});
	#resting: AbortController | undefined;
	/** Hears whether some of its own work while no turn is under way: nothing else says then that it is at work. */
	worksOn: (isWorking: boolean) => void = () => {};
	/** The machine it works on; `""`: not known. */
	machine = "";
	/** The harnesses' provider, as the choice it was started by names it; `""`: not known. */
	provider = "";
	/** Where it works in a worktree of ours: what to say of it at the end of a turn. */
	place: (() => Promise<string>) | undefined;
	/** What was chosen for it, `effort` by Pi's name; none: its own default. */
	#picked: (Choice & { readonly id: string }) | undefined;
	#idle: NodeJS.Timeout | undefined;

	constructor(harness: HarnessId, level: Level, folder: string, launch: Launch, leads = false) {
		this.leads = leads;
		this.harness = harness;
		this.#reader = new OwnReader(harness);
		this.level = level;
		this.#held = level;
		this.#folder = folder;
		this.#launch = launch;
	}

	get running(): boolean {
		return this.#running;
	}

	/** Whether it ended its turn, and this one stays open for what it says once its own subagents are done. */
	get lingers(): boolean {
		return this.#lingers;
	}

	/** Whether what it says, does and asks belongs to a turn. */
	get #isOpen(): boolean {
		return this.#running || this.#lingers;
	}

	/** Whether there is news to come, or some nobody read: a turn may end while Pi still shows its last step. */
	get unread(): boolean {
		return this.#isOpen || this.#events.length > 0;
	}

	/** Whether it takes a message in the middle of a turn. */
	get steers(): boolean {
		return this.#can.steers;
	}

	get takesPictures(): boolean {
		return this.#can.pictures && modelTakesPictures(this.#options);
	}

	/** The model, effort and speed it has now, by its own values; `""`: it has no such setting. */
	get chosen(): Choice {
		return {
			model: selectIn(this.#options, "model")?.current ?? "",
			effort: selectIn(this.#options, "thought_level")?.current ?? "",
			speed: selectIn(this.#options, "speed")?.current ?? "",
		};
	}

	/** What it says it works with, its model by name; the speed `""`: its normal one. */
	get runs(): Choice {
		const { model, effort, speed } = this.chosen;
		const models = selectIn(this.#options, "model")?.choices ?? [];
		const group = groupsOf(this.harness, models).find(
			({ id, variants }) => id === model || variants.some((one) => one.id === model),
		);
		const variant = group?.variants.find(({ id }) => id === model);
		const listed = models.find(({ value }) => value === model);
		const speeds = selectIn(this.#options, "speed");
		return {
			// Its default says in its words which one that is.
			model: (model === BY_ITSELF && listed?.about) || (group?.name ?? listed?.name ?? model),
			effort: effort || (variant?.effort ?? ""),
			speed: speeds === undefined ? (variant?.speed ?? "") : speed === normalSpeed(speeds) ? "" : speedNamed(speed),
		};
	}

	/** What was chosen, where it says that it works with something else. */
	get asked(): Choice | undefined {
		const picked = this.#picked;
		if (picked === undefined) return undefined;
		const { effort, speed, model } = this.runs;
		const isSame =
			this.chosen.model === picked.id &&
			(picked.effort === "" || effort === "" || levelOf(effort) === picked.effort) &&
			speed === picked.speed;
		if (isSame) return undefined;
		return {
			model: this.chosen.model === picked.id ? model : picked.model,
			effort: picked.effort,
			speed: picked.speed,
		};
	}

	/** Why its speed isn't the one chosen, where it says so: after a dash, in its setting. */
	get why(): string {
		return this.asked?.speed ? (selectIn(this.#options, "speed")?.about.split(" — ")[1] ?? "") : "";
	}

	/** The name of its mode. */
	get mode(): string {
		const mode = selectIn(this.#options, "mode");
		return mode?.choices.find(({ value }) => value === mode.current)?.name ?? mode?.current ?? "";
	}

	get known(): Known {
		return this.#options === undefined ? UNKNOWN : knownIn(this.harness, this.#options);
	}

	/** What it asks a person now, by its step's title; `""`: nothing. */
	get waits(): string {
		return [...this.#newest.values()].find(({ question }) => question !== undefined)?.title ?? "";
	}

	/** What a person refused in the turn, by its steps' titles. */
	get refused(): readonly string[] {
		return [...this.#steps.values()].flatMap(({ refused, title }) => (refused ? [title] : []));
	}

	/** What was said and nobody read, taken out: the rest of a turn that something written meanwhile ended. */
	rest(): TurnEvent[] {
		return this.#events.splice(0);
	}

	/** The harness's session, opened again by its id when it had one; `fresh`: it remembers nothing. */
	async open(session: string): Promise<{ readonly session: string; readonly fresh: boolean }> {
		clearTimeout(this.#idle);
		if (this.#process !== undefined && this.#session !== "") return { session: this.#session, fresh: false };
		this.#session = "";
		this.#opening = session;
		const process: AcpProcess = new AcpProcess(
			this.harness,
			this.#folder,
			{
				update: (update, session) => this.#heard(update, session),
				permission: (request) => this.#ask(request),
				...(HARNESSES[this.harness].asksFields && { fields: (request: Json) => this.#askFields(request) }),
				exited: (why) => {
					if (this.#process !== process) return;
					// Nothing is left to end, but what waited for it goes too.
					this.own.ended(`${HARNESSES[this.harness].title} ended.`, Date.now());
					this.#process = undefined;
					this.#closeHttp();
					// Its answer was still to come.
					if (this.#lingers) this.#finish({ kind: "failed", error: new Error(why) });
					this.#watchRest();
				},
				...(this.leads && { mcp: (request: Json, id: unknown) => this.#asksLead(request, id) }),
				told: (method, params) => {
					if (method === "quota/status_update") this.#limited(params);
					if (method === "$/cancel_request") this.#takesBack(params.requestId);
					const news = this.#session === "" ? undefined : this.#reader.told(method, params);
					if (news !== undefined) this.#news(news);
				},
			},
			this.#launch,
		);
		this.#process = process;
		try {
			const hello = await initialize(process, HARNESSES[this.harness].asksFields, TELL_OWN[this.harness]);
			const capabilities = asRecord(hello.agentCapabilities);
			this.#can = {
				steers: asRecord(asRecord(hello._meta).steering).supported === true,
				pictures: asRecord(capabilities.promptCapabilities).image === true,
				limits: Object.hasOwn(capabilities, "quota"),
			};
			// Over this very connection where it takes that, else by HTTP on this machine.
			const takes = asRecord(capabilities.mcpCapabilities);
			const isOver = this.leads && takes.acp === true;
			this.#leadId = isOver ? randomUUID() : "";
			if (this.leads && !isOver && takes.http === true && this.isHere) await this.#openHttp();
			const where = {
				cwd: process.folder ?? this.#folder,
				mcpServers: isOver ? [leadServer(this.#leadId)] : this.#leadHttp ? [this.#leadHttp.declared] : [],
				// Else its model finds these tools only by looking for them.
				...(this.#leadHttp !== undefined &&
					this.harness === "antigravity" && { _meta: { antigravity: { eagerMcpServers: [LEAD_NAME] } } }),
			};
			let opened: Json | undefined;
			if (session !== "") {
				const resumes = Object.hasOwn(asRecord(capabilities.sessionCapabilities), "resume");
				opened = await process
					.request(resumes ? "session/resume" : "session/load", { sessionId: session, ...where })
					// It lost the session: a new one.
					.catch(() => undefined);
			}
			const fresh = opened === undefined;
			opened ??= await process.request("session/new", where);
			const id = fresh ? asText(opened.sessionId) : session;
			this.#options = opened.configOptions;
			if (this.level !== "own") await this.#enter(process, id);
			this.#session = id;
			this.changed();
			return { session: id, fresh };
		} catch (error) {
			this.#closeHttp();
			process.close();
			if (this.#process === process) this.#process = undefined;
			throw error;
		}
	}

	/**
	 * Puts the harness in its mode for the level asked for. One it doesn't offer or refuses leaves it asking first, which
	 * is told; one that can't even do that, or works in a mode that does more, isn't started.
	 */
	async #enter(process: AcpProcess, sessionId: string): Promise<void> {
		const { title, starts, stricter } = HARNESSES[this.harness];
		const start = this.level === "own" ? undefined : starts[this.level];
		if (start === undefined) throw new Error(`${title} has no mode for that permission. Choose another one.`);
		this.#held = this.level;
		this.#refusal = "";
		// It has no mode for this: how it was started makes it.
		if (start.mode === undefined) return;
		// A person put it in one that does less, in this session: it stays.
		if (stricter?.includes(selectIn(this.#options, "mode")?.current ?? "")) return;
		const why = await this.#tryMode(process, sessionId, start.mode);
		if (why === undefined) return;
		// What was started to ask nothing can't be made to ask by its mode.
		const { ask } = starts;
		if (this.level === "ask" || start.args !== undefined || ask.env !== undefined || ask.mode === undefined)
			throw new Error(
				`${title} doesn't offer its mode that asks before it acts, so it wasn't started. Its version may be too new or too old for this plugin.`,
			);
		this.#held = "ask";
		this.#refusal = why;
		if ((await this.#tryMode(process, sessionId, ask.mode)) !== undefined)
			throw new Error(
				`${title} refused the permission chosen (${why}), and doesn't offer its mode that asks before it acts. So it wasn't started.`,
			);
	}

	/** Sets `mode`; answers why it isn't in it: not offered, refused, or in another one all the same. */
	async #tryMode(process: AcpProcess, sessionId: string, mode: string): Promise<string | undefined> {
		const setting = selectIn(this.#options, "mode");
		if (setting === undefined || !setting.choices.some(({ value }) => value === mode)) return "it isn't offered here";
		try {
			// Set also when it says it is in it: a resumed session may tell the mode it starts with.
			await this.#set(process, sessionId, setting.id, mode);
		} catch (error) {
			if (!(error instanceof AcpError)) throw error;
			return error.message;
		}
		const now = selectIn(this.#options, "mode")?.current;
		return now === mode ? undefined : `it stayed in its mode ${now}`;
	}

	/** How much it was to do unasked and what it does by the mode it says it has, and why where that differs. */
	get permission(): Now["permission"] {
		const start = this.#held === "own" ? undefined : HARNESSES[this.harness].starts[this.#held];
		const mode = selectIn(this.#options, "mode")?.current;
		// A mode that is none of these reads by its name; a start without one of its own can't be read back.
		const is =
			start?.mode === undefined || start.mode === mode ? this.#held : (levelOfMode(this.harness, mode ?? "") ?? "");
		return { asked: this.level, is, why: this.#refusal };
	}

	async #set(process: AcpProcess, sessionId: string, configId: string, value: string): Promise<void> {
		const { configOptions } = await process.request("session/set_config_option", { sessionId, configId, value });
		if (configOptions !== undefined) this.#options = configOptions;
		this.changed();
	}

	/** Has it answer with what it had by itself, by its own values. */
	async restore({ model, effort, speed }: Choice): Promise<void> {
		this.#picked = undefined;
		await this.#choose("model", model);
		await this.#choose("thought_level", effort);
		await this.#setSpeed(speed);
	}

	/**
	 * Has it answer with one of its own models from now on, at the effort nearest to `level` and at `speed` (`""`: its
	 * normal one), each where it offers that. No `level`: `effort`, one of its own values.
	 */
	async pick(
		{ model, speed }: { readonly model: string; readonly speed: string },
		level: ThinkingLevel | undefined,
		effort: string,
	): Promise<void> {
		const { title } = HARNESSES[this.harness];
		const models = selectIn(this.#options, "model")?.choices ?? [];
		const isListed = models.some(({ value }) => value === model);
		const isGroup = groupsOf(this.harness, models).some(({ id, variants }) => id === model && variants.length > 0);
		// Where effort and speed are in the ids: the one of them that is this choice, as it is listed.
		const variant = isListed && !isGroup ? undefined : variantFor(this.harness, models, model, level, speed);
		const id = variant?.id ?? model;
		if (!models.some(({ value }) => value === id))
			throw new Error(
				`${title} doesn't offer the model ${model} here, or your plan there lacks it. ${offers(groupsOf(this.harness, models))}`,
			);
		await this.#choose("model", id);
		// Each model has its own efforts and speeds, so they are read after it is set.
		const efforts = effortsIn(this.#options);
		const wanted = level === undefined ? undefined : nearest(efforts, level);
		await this.#choose("thought_level", wanted === undefined ? effort : wanted === "off" ? "none" : wanted);
		await this.#setSpeed(speed);
		// An id of before 0.8.0 names its effort itself.
		const isWhole = HARNESSES[this.harness].effortInId === true && variant === undefined;
		const { name = model } = models.find(({ value }) => value === id) ?? {};
		this.#picked = { id, model: name, effort: isWhole ? "" : (level ?? ""), speed };
		this.changed();
	}

	/** Sets the setting of `category` to `value`, where it has that and isn't there already. */
	async #choose(category: Parameters<typeof selectIn>[1], value: string): Promise<void> {
		const setting = selectIn(this.#options, category);
		if (this.#process === undefined || value === "" || setting === undefined || value === setting.current) return;
		if (setting.choices.some((one) => one.value === value))
			await this.#set(this.#process, this.#session, setting.id, value);
	}

	/** Sets its speed by its own value or a choice's name; its normal one where it has no such speed. */
	async #setSpeed(speed: string): Promise<void> {
		const setting = selectIn(this.#options, "speed");
		if (setting === undefined) return;
		const found = setting.choices.find(
			({ value }) => value === speed || (speed !== "" && speedNamed(value) === speed),
		);
		await this.#choose("speed", found?.value ?? normalSpeed(setting));
	}

	/**
	 * Gives it `prompt` in the middle of its turn, and waits a moment for its word that it took it. The turn is never cut
	 * for it: one it didn't take is `left` for after the turn, and one it said nothing of is `unsure`.
	 */
	async steer(prompt: readonly Json[], since: number): Promise<void> {
		const params = { sessionId: this.#session, prompt, _meta: { steering: { idleBehavior: "promptRequired" } } };
		const given: Given = { since, prompt, is: "unsure", told: Promise.resolve() };
		given.told = (this.#process?.request("_session/steering", params) ?? Promise.resolve({} as Json)).then(
			(answer) => {
				given.is = answer.outcome === "injected" ? "taken" : "left";
			},
			(error: unknown) => {
				// Its process going says nothing of what it took.
				if (error instanceof AcpError) given.is = "left";
			},
		);
		this.#given.push(given);
		await this.#toldOf(given);
	}

	/** Until when what was written waits for the end of its turn (`hold`); 0: nothing does. Not told yet, so not kept as told. */
	held = 0;

	/** Keeps `prompt`, written until `newest`, for after its turn: it takes nothing in the middle of one, and this can wait. */
	hold(prompt: readonly Json[], since: number, newest: number): void {
		this.#given.push({ since, prompt, is: "left", told: Promise.resolve() });
		this.held = newest;
	}

	#toldOf({ told }: Given, wait = STEER_MS): Promise<void> {
		let late: NodeJS.Timeout | undefined;
		const time = new Promise<void>((resolve) => {
			late = setTimeout(resolve, wait);
		});
		return Promise.race([told, time]).finally(() => clearTimeout(late));
	}

	/** What it had been told before the first message it didn't take; `undefined`: it left none, or didn't say yet. */
	async toldUntil(): Promise<number | undefined> {
		await Promise.all(this.#given.map((one) => this.#toldOf(one, SOON_MS)));
		return this.#given.find(({ is }) => is === "left")?.since;
	}

	/** After a turn: what it was given in it and didn't take, and whether it said nothing of something. */
	async givenBack(): Promise<{ readonly left: readonly Json[]; readonly isUnsure: boolean }> {
		const given = this.#given.splice(0);
		await Promise.all(given.map((one) => this.#toldOf(one)));
		return {
			left: given.flatMap(({ is, prompt }) => (is === "left" ? prompt : [])),
			isUnsure: given.some(({ is }) => is === "unsure"),
		};
	}

	/** Starts a turn; `over` hears its end. */
	start(said: string | readonly Json[], over: () => void): void {
		clearTimeout(this.#quiet);
		clearTimeout(this.#idle);
		this.#endMessage();
		if (this.#lingers) {
			// It may be in the middle of its late answer: nothing of that is dropped.
			this.#events = this.#events.filter(({ kind }) => kind !== "done");
			this.#lingers = false;
		} else {
			this.#events = this.#events.filter(({ kind }) => kind === "text" || kind === "thought");
			this.#newest.clear();
			this.#steps.clear();
			this.#leadSteps.clear();
			this.#reported.clear();
			this.#messages.clear();
			this.#whole.clear();
			this.#words = [];
		}
		this.#given = [];
		this.held = 0;
		this.#isUnheard = false;
		this.#running = true;
		this.#keepLooking();
		this.#watchRest();
		this.count++;
		this.#cancelled = false;
		this.#over = over;
		this.#ended = this.#turn(typeof said === "string" ? [{ type: "text", text: said }] : said);
	}

	async #turn(prompt: readonly Json[]): Promise<void> {
		try {
			if (this.#process === undefined) throw new Error(`${HARNESSES[this.harness].title} ended.`);
			// At once: what comes right behind its answer, such as the end of a subagent, comes after the turn.
			await this.#process.request("session/prompt", { sessionId: this.#session, prompt }, ({ stopReason }) =>
				this.#answered(asText(stopReason), undefined),
			);
		} catch (failure) {
			this.#answered("", failure instanceof Error ? failure : new Error(String(failure)));
		}
	}

	/** The harness ended its turn, or that failed. */
	#answered(reason: string, error: Error | undefined): void {
		this.#running = false;
		this.#dropLead();
		this.#endMessage();
		const isWhole = error === undefined && reason !== "cancelled" && !this.#cancelled;
		// One that ended as the turn did. Only these two begin a turn by themselves for it.
		const isUnheard =
			(this.#isUnheard || this.#isOwed) && (this.harness === "claude-code" || this.harness === "opencode");
		this.#news(this.#reader.over(isWhole));
		const goesOn = isWhole && (this.own.working.length > 0 || isUnheard) && this.#process !== undefined;
		for (const step of this.#newest.values()) {
			// One of its subagents that works on may still ask.
			if (goesOn && step.question?.isOwns === true) continue;
			step.question?.settle(undefined);
			if (!isOver(step)) step.status = "cancelled";
		}
		if (this.#can.limits)
			this.#process?.request("quota/status", {}).then(
				(told) => this.#limited(told),
				() => {},
			);
		if (goesOn) {
			this.#lingers = true;
			this.#lateEnds = isUnheard ? 1 : 0;
			this.#lateWords = false;
			for (const { id } of this.own.working) this.#behind.add(id);
			for (const id of this.#messages) this.#whole.add(id);
			this.#limitLate();
			this.#events.push({ kind: "done", reason, goesOn, why: "" });
			this.#watchRest();
			this.#awaitQuiet();
			this.#wake();
			return;
		}
		this.#finish(error === undefined ? { kind: "done", reason, goesOn: false, why: "" } : { kind: "failed", error });
	}

	/** Its own subagents work on for so long at most. */
	#limitLate(): void {
		this.#idle = setTimeout(() => {
			if (this.own.working.length === 0) this.#limitLate();
			else this.close(`its own subagents still worked ${(IDLE_MS * IDLE_TIMES) / 60_000} minutes after its turn.`);
		}, IDLE_MS * IDLE_TIMES);
		this.#idle.unref();
	}

	/** The turn is over for good. */
	#finish(event: TurnEvent): void {
		this.#isOwed = false;
		this.#behind.clear();
		clearTimeout(this.#quiet);
		clearTimeout(this.#idle);
		this.#endMessage();
		if (this.#lingers) {
			this.#lingers = false;
			this.#dropLead();
			for (const step of this.#newest.values()) {
				step.question?.settle(undefined);
				if (!isOver(step)) step.status = "cancelled";
			}
		}
		this.#events.push(event);
		this.#over();
		this.#wake();
		if (this.#process !== undefined) this.#rest(IDLE_TIMES);
		this.#watchRest();
	}

	/** Its late answer is whole once nothing works, asks or is said for a while; each news of it begins that anew. */
	#awaitQuiet(): void {
		clearTimeout(this.#quiet);
		if (!this.#lingers) return;
		this.#keepLooking();
		if (this.own.working.length > 0 || [...this.#newest.values()].some((step) => !isOver(step))) return;
		this.#quiet = setTimeout(() => this.#endLate(), QUIET_MS);
	}

	#endLate(): void {
		if (this.#lingers) this.#finish({ kind: "done", reason: "end_turn", goesOn: false, why: "" });
	}

	/** Claude Code says that a turn it began by itself is over: nothing more comes, if that was about the only one that ended. */
	#endedByItself(): void {
		if (!this.#lateWords) return;
		if (this.#lateEnds <= 1) this.#isOwed = false;
		if (!this.#lingers) return;
		const ends = this.#lateEnds;
		this.#lateEnds = 0;
		this.#lateWords = false;
		const isOpen = this.own.working.length > 0 || [...this.#newest.values()].some((step) => !isOver(step));
		if (ends === 1 && !isOpen) this.#endLate();
	}

	/** What only time decides is looked at while there is something to decide: not all the while its subagents work. */
	#keepLooking(): void {
		const isNeeded = () =>
			this.#running ||
			(this.#lingers && (this.#events.length > 0 || [...this.#newest.values()].some((step) => !isOver(step))));
		if (this.#look !== undefined || !isNeeded()) return;
		this.#look = setInterval(() => {
			this.#wake();
			if (isNeeded()) return;
			clearInterval(this.#look);
			this.#look = undefined;
		}, LOOK_MS);
	}

	/** Words of the harness itself. A message it told before it ended its turn isn't told again. */
	#say(kind: "text" | "thought", text: string, id: string): void {
		if (id !== "" && this.#whole.has(id)) return;
		if (id !== "") this.#messages.add(id);
		this.#lateWords = true;
		this.#isUnheard = false;
		if (kind === "thought") {
			this.#endMessage();
			this.#events.push({ kind, text });
			this.#wake();
			return;
		}
		if (id !== this.#message.id) this.#endMessage(id);
		const message = this.#message;
		if (message.text.length <= REPEATED_MAX) message.text += text;
		const said = message.text.trim();
		if (this.#lingers && this.#words.some((one) => one.startsWith(said))) {
			message.held += text;
			return;
		}
		this.#events.push({ kind, text: message.held + text });
		message.held = "";
		this.#wake();
	}

	#endMessage(id = ""): void {
		const { text, held } = this.#message;
		const said = text.trim();
		// Only the start of an earlier one: something new after all.
		if (held.trim() !== "" && !this.#words.includes(said)) this.#events.push({ kind: "text", text: held });
		if (said !== "" && said.length <= REPEATED_MAX && !this.#words.includes(said))
			this.#words = [...this.#words, said].slice(-REPEATS);
		this.#message = { id, text: "", held: "" };
	}

	/** Lets the process go once nothing is asked of it for a while, or its own subagents took too long. */
	#rest(times: number): void {
		this.#idle = setTimeout(() => {
			if (times > 1 && this.own.working.length > 0) this.#rest(times - 1);
			else this.close();
		}, IDLE_MS);
		this.#idle.unref();
	}

	/** Asks the harness to end the turn under way and waits until it did; one that doesn't is ended itself. */
	async cancel(): Promise<void> {
		// Nothing is asked of it that it could end, and not each one of its own can be stopped alone: it goes, and they with it.
		if (this.#lingers) return this.close();
		if (!this.#running) return;
		if (this.#cancelled) return this.#ended;
		this.#cancelled = true;
		this.#dropLead();
		for (const step of this.#newest.values()) step.question?.settle(undefined);
		// Whoever stops the harness stops all of it: some of its subagents would work on.
		for (const { id, canStop } of this.own.working) if (canStop) this.stopOwn(id);
		this.#process?.notify("session/cancel", { sessionId: this.#session });
		const late = setTimeout(() => this.close(), STOP_MS);
		await this.#ended;
		clearTimeout(late);
	}

	/** Ends the process; its session can be opened again. `why`: what those of its own that still worked are told ended them. */
	close(why = ""): void {
		clearTimeout(this.#idle);
		this.#stopWatching();
		for (const { late } of this.#ownStops.values()) clearTimeout(late);
		this.#ownStops.clear();
		this.#ownModes.clear();
		const process = this.#process;
		this.#process = undefined;
		this.#session = "";
		this.#dropLead();
		this.#closeHttp();
		const words = why === "" ? "" : `${HARNESSES[this.harness].title} was closed: ${why}`;
		this.own.ended(words, Date.now());
		process?.close(words || undefined);
		if (this.#lingers)
			this.#finish(
				why === ""
					? { kind: "failed", error: new Error(`${HARNESSES[this.harness].title} was closed.`) }
					: { kind: "done", reason: "end_turn", goesOn: false, why: words },
			);
	}

	/** Stops its own subagent `id` alone, and ends the harness if that one works on all the same; false: it can't. */
	stopOwn(id: string): boolean {
		const session = this.own.sessionOf(id);
		const row = session === undefined ? undefined : this.own.of(session);
		if (session === undefined || row?.canStop !== true || this.#process === undefined) return false;
		const { since, name } = row;
		const before = this.#ownStops.get(session);
		if (before?.since === since) return true;
		clearTimeout(before?.late);
		this.#process.notify("session/cancel", { sessionId: session });
		const late = setTimeout(() => {
			this.#ownStops.delete(session);
			if (this.#isStill(session, since))
				this.close(`its subagent "${name}" was told to stop and didn't stop in time.`);
		}, STOP_MS);
		this.#ownStops.set(session, { since, late });
		return true;
	}

	/** Whether that one of its own is at the work it began at `since`. */
	#isStill(session: string, since: number): boolean {
		const row = this.own.of(session);
		return row !== undefined && isAtWork(row) && row.since === since;
	}

	/** Between turns, while some of its own work: a person who lets the chat do less means them too. */
	#watchRest(): void {
		const isNeeded = !this.#running && this.#process !== undefined && this.own.working.length > 0;
		if (isNeeded === (this.#resting !== undefined)) return;
		this.#stopWatching();
		if (!isNeeded) return;
		const resting = new AbortController();
		this.#resting = resting;
		this.worksOn(true);
		this.lessAllowed(resting.signal)
			// Lost, as when Pi itself ends: then this turn is cut, not over. So once more, a moment later.
			.catch(async () => {
				await new Promise((resolve) => setTimeout(resolve, LOST_MS).unref());
				return resting.signal.aborted ? "" : this.lessAllowed(resting.signal);
			})
			// Not known any more is as good as less.
			.catch(() => "it isn't known any more how much this chat may do.")
			.then((why) => {
				if (!resting.signal.aborted) this.close(why);
			});
	}

	#stopWatching(): void {
		if (this.#resting === undefined) return;
		this.#resting.abort();
		this.#resting = undefined;
		this.worksOn(false);
	}

	/** An update of its session, or of one of its own subagents'. */
	#heard(update: Json, session: string): void {
		const root = this.#session;
		// While a session opens it may tell again what is kept already.
		if (root === "") {
			if (this.#opening === "" || session === "" || session === this.#opening) this.#update(update);
			return;
		}
		const { news, isChats } = this.#reader.update(update, session === "" ? root : session, root);
		this.#news(news);
		if (isChats) this.#update(update);
	}

	#news(news: readonly OwnNews[]): void {
		const before = this.own.working.map(({ id }) => id);
		for (const one of news) {
			const made = this.own.take(one, Date.now());
			// The chat shows who it started, as Pi's agent's: one under another stands in the list alone.
			if (made !== undefined && made.parent === "" && this.#isOpen) this.#started(made.id, made.name);
			const mode = one.update === undefined ? "" : modeIn(one.update);
			if (mode !== "") this.#ownModes.set(one.child, mode);
			this.#keepOwnLevel(one.child);
		}
		this.#watchRest();
		if (news.length === 0) return;
		const now = new Set(this.own.working.map(({ id }) => id));
		const ended = before.filter((id) => !now.has(id));
		if (ended.length > 0) {
			this.#lateEnds += ended.length;
			// Only what it says from here on can be about this one.
			this.#lateWords = false;
			this.#isUnheard = true;
		}
		for (const id of ended) if (this.#behind.delete(id)) this.#isOwed = true;
		this.#awaitQuiet();
	}

	#started(id: string, name: string): void {
		const step = this.#stepped({
			toolCallId: `own-${id}`,
			title: name || "Subagent",
			kind: OWN_KIND,
			status: "completed",
		});
		step.file = `${this.chat}/${id}`;
	}

	/** A subagent of its own never does more unasked than it was started for itself: one that would has to end. */
	#keepOwnLevel(session: string): void {
		const mode = this.#ownModes.get(session);
		const row = this.own.of(session);
		if (this.#held === "own" || mode === undefined || row === undefined || !isAtWork(row)) return;
		const level = levelOfMode(this.harness, mode);
		if (level === undefined || rankOf(level) <= rankOf(this.#held)) return;
		const { id, name, since, canStop } = row;
		// Said and done once, however often it tells its mode.
		if (this.#ownStops.get(session)?.since === since || (this.#running && this.#cancelled)) return;
		const what = `It went to a mode that does more without asking (${mode}) than this chat may.`;
		if (canStop) {
			this.own.note(session, `${what} It was told to stop.`);
			this.stopOwn(id);
			return;
		}
		const why = `its subagent "${name}" went to a mode that does more without asking (${mode}) than this chat may, and can't be stopped alone.`;
		if (!this.#running) {
			this.own.note(session, what);
			this.close(why);
			return;
		}
		this.own.note(session, `${what} It can't be stopped alone, so the turn was told to stop.`);
		// It may be one that works on after the turn.
		void this.cancel().then(() => {
			if (this.#isStill(session, since)) this.close(why);
		});
	}

	/** One request to the server it leads others with. */
	async #asksLead(request: Json, message: unknown): Promise<Json> {
		if (this.#leadId === "" || request.serverId !== this.#leadId) throw new AcpError(-32002, "No such MCP server");
		// A session of its own subagents isn't the one that leads here.
		const session = asText(request.sessionId);
		if (session !== "" && this.#session !== "" && session !== this.#session)
			throw new AcpError(-32602, "Only the agent of this chat itself may use this server");
		const step = asText(request.toolCallId);
		// While its own subagents work, a call that doesn't say whose it is may be one of theirs.
		const isUnsigned = namesCaller(this.harness) && (session === "" || step === "");
		if (asText(request.method) === "tools/call" && isUnsigned && this.own.working.length > 0)
			throw new AcpError(
				-32602,
				"It isn't known whether the agent of this chat itself calls this, so it isn't done",
			);
		return answerLead(request, CLIENT_VERSION, (call) => this.#leadCall(call, message, step));
	}

	/** Has Pi do `call`; `message`: what a taking back names, `step`: the harness's own call it is, `""`: not known. */
	#leadCall(call: LeadCall, message: unknown, step: string): Promise<LeadAnswer> {
		if (!this.#isOpen || this.#cancelled)
			return Promise.resolve(notDone("This works only in the middle of your turn. Nothing was done."));
		const id = `lead_${randomUUID()}`;
		return new Promise((settle) => {
			this.#leading.set(id, { message, step, settle });
			if (step !== "") this.#hideLead(step);
			this.#events.push({ kind: "lead", id, call });
			this.#wake();
		});
	}

	/** The same server over HTTP, for this process of the harness alone. */
	async #openHttp(): Promise<void> {
		const process = this.#process;
		const opened = await openLeadHttp(LEAD_NAME, (request, signal) =>
			answerLead(request, CLIENT_VERSION, async (call) => {
				const { step, why } = await this.#ownCallOf(call, signal);
				if (why !== undefined && this.#isOpen && !this.#cancelled) return notDone(REFUSED[why]);
				// Whoever asked went away: what nobody began isn't done.
				signal.addEventListener("abort", () => this.#takesBack(signal), { once: true });
				return this.#leadCall(call, signal, step);
			}),
		);
		// Closed meanwhile.
		if (this.#process !== process || process === undefined) opened.close();
		else {
			this.#leadHttp = opened;
			process.hide(opened.key);
		}
	}

	#closeHttp(): void {
		this.#leadHttp?.close();
		this.#leadHttp = undefined;
		this.#reported.clear();
	}

	/**
	 * The call of the chat's own agent that `call` is: `step`, by the harness's id, once the harness told of it, `""` when a script
	 * of that agent's makes it, which is shown as what it is. `why`: it told of none in time (`lead-calls.ts`).
	 */
	async #ownCallOf(
		call: LeadCall,
		signal: AbortSignal,
	): Promise<{ readonly step: string; readonly why?: keyof typeof REFUSED }> {
		const isOpen = ({ id }: Reported) => {
			const step = this.#newest.get(id);
			return step !== undefined && !isOver(step);
		};
		const until = Date.now() + REPORTED_MS;
		let isAlone = true;
		for (;;) {
			const open = [...this.#reported.values()].filter(isOpen);
			const found = open.find((one) => one.used === 0 && tellsOf(one, call, fieldsOf(call.tool)));
			if (found !== undefined) {
				found.used++;
				return { step: found.id };
			}
			// A script doesn't say what it calls with: a subagent at work at any moment since may be the one that calls.
			isAlone &&= this.own.working.length === 0;
			const scripts = open.filter((one) => runs(one, call));
			const script = scripts.find((one) => one.used < SCRIPT_CALLS);
			if (isAlone && script !== undefined) {
				script.used++;
				return { step: "" };
			}
			if (Date.now() > until || !this.#isOpen || this.#cancelled || signal.aborted)
				return { step: "", why: scripts.length === 0 ? "unseen" : isAlone ? "many" : "shared" };
			await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
		}
	}

	/** Its own call `call` is one of ours: Pi shows it, so it isn't shown twice. */
	#hideLead(call: string, step = this.#newest.get(call)): void {
		this.#leadSteps.add(call);
		if (step === undefined) return;
		step.isLead = true;
		this.#events = this.#events.filter((event) => event.kind !== "step" || event.step !== step);
	}

	/** What came of the call `id`; `isShown`: Pi shows it, else the harness's own step does. */
	answer(id: string, answer: LeadAnswer, isShown = true): void {
		const waiting = this.#leading.get(id);
		if (waiting === undefined) return;
		this.#leading.delete(id);
		if (!isShown) {
			this.#leadSteps.delete(waiting.step);
			const step = this.#newest.get(waiting.step);
			if (step !== undefined) {
				step.isLead = false;
				// It was taken out before anybody saw it: its end makes it seen.
				step.passed = true;
			}
		}
		waiting.settle(answer);
	}

	/** It gave up a call: one that nobody began isn't done any more. */
	#takesBack(message: unknown): void {
		for (const [id, waiting] of this.#leading) {
			if (waiting.message !== message) continue;
			this.#events = this.#events.filter((event) => event.kind !== "lead" || event.id !== id);
			this.answer(id, notDone("You gave this up before it was done. Look with `children` whether it happened."));
		}
	}

	/** The turn is over: nobody waits for its calls. */
	#dropLead(): void {
		this.#events = this.#events.filter(({ kind }) => kind !== "lead");
		for (const id of [...this.#leading.keys()])
			this.answer(id, notDone("Your turn ended before this was done. Look with `children` whether it happened."));
	}

	step(key: string): Step | undefined {
		return this.#steps.get(key);
	}

	/** Until `ready` holds, looked at again at each news of the harness and every moment of a turn. */
	async until(ready: () => boolean, signal: AbortSignal | undefined): Promise<void> {
		while (!ready()) {
			signal?.throwIfAborted();
			await new Promise<void>((resolve) => {
				const wake = () => {
					this.#wakes.delete(wake);
					signal?.removeEventListener("abort", wake);
					resolve();
				};
				this.#wakes.add(wake);
				signal?.addEventListener("abort", wake, { once: true });
			});
		}
	}

	/** The next event; `undefined`: none is there, and `isCalled` says that something else has to be done first. */
	next(signal: AbortSignal | undefined): Promise<TurnEvent>;
	next(signal: AbortSignal | undefined, isCalled: () => boolean): Promise<TurnEvent | undefined>;
	async next(signal: AbortSignal | undefined, isCalled: () => boolean = () => false): Promise<TurnEvent | undefined> {
		const isThere = () => {
			const [event] = this.#events;
			return event !== undefined && (event.kind !== "step" || isTold(event.step, Date.now()));
		};
		await this.until(() => isThere() || isCalled(), signal);
		return isThere() ? this.#events.shift() : undefined;
	}

	/** A step of ours, over at once: with it Pi's run goes on, where an answer would end it. */
	mark(): Step {
		const step = this.#stepped({
			toolCallId: `mark-${randomUUID()}`,
			title: "Took a message",
			kind: CAME_KIND,
			status: "completed",
		});
		this.#events = this.#events.filter((event) => event.kind !== "step" || event.step !== step);
		return step;
	}

	/** Has whoever waits in `next` look again. */
	look(): void {
		this.#wake();
	}

	/** The steps told right after one another: the harness runs them at once. */
	together(): Step[] {
		const steps: Step[] = [];
		for (;;) {
			const [event] = this.#events;
			if (event?.kind !== "step" || !isTold(event.step, Date.now())) return steps;
			steps.push(event.step);
			this.#events.shift();
		}
	}

	/** Whether `step`, still at work, has to let a later one be seen: one that asks, or any once it was long shown. */
	hides(step: Step): boolean {
		const long = Date.now() - step.since > SHOWN_MS;
		return this.#events.some(
			(event) => event.kind === "lead" || (event.kind === "step" && (long || event.step.question !== undefined)),
		);
	}

	/** `step` is shown no longer: what comes of it makes a new one. */
	pass(step: Step): void {
		step.passed = true;
		if (step.question !== undefined) this.#again(step);
	}

	/** `step` as a new one, with what it is and what it asks. */
	#again(step: Step): Step {
		const next: Step = {
			...step,
			key: `${step.call}#${this.#steps.size}`,
			passed: false,
			isLead: false,
			asked: false,
			refused: false,
			since: Date.now(),
		};
		step.question = undefined;
		this.#newest.set(step.call, next);
		this.#told(next);
		return next;
	}

	#told(step: Step): void {
		this.#steps.set(step.key, step);
		this.#events.push({ kind: "step", step });
		this.#wake();
	}

	#wake(): void {
		for (const wake of [...this.#wakes]) wake();
	}

	#limited(told: Json): void {
		this.limits = limitsIn(told);
		this.changed();
	}

	/** What it tells of itself, at any time. */
	#toldOfItself(update: Json): void {
		switch (update.sessionUpdate) {
			case "available_commands_update":
				this.commands = commandsIn(update, refusedBy(this.harness, this.level));
				break;
			case "config_option_update":
				this.#options = update.configOptions;
				break;
			case "plan":
				this.plan = planIn(update);
				break;
			case "usage_update":
				this.usage = usageIn(update) ?? this.usage;
				break;
			default:
				return;
		}
		this.changed();
	}

	#update(update: Json): void {
		this.#toldOfItself(update);
		// Between turns a harness only tells of itself, or replays what is known.
		if (!this.#isOpen) return;
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
			case "agent_thought_chunk":
				if (text === "") break;
				this.#say(
					update.sessionUpdate === "agent_message_chunk" ? "text" : "thought",
					text,
					asText(update.messageId),
				);
				this.#awaitQuiet();
				break;
			case "tool_call":
			case "tool_call_update":
				this.#endMessage();
				this.#isUnheard = false;
				this.#stepped(update);
				this.#awaitQuiet();
				break;
			case "usage_update":
				if (asRecord(update._meta)[BY_ITSELF_MARK] !== undefined) this.#endedByItself();
				break;
			case "current_mode_update":
				this.#keepLevel(asText(update.currentModeId));
				break;
			case "config_option_update":
				this.#keepLevel(selectIn(update.configOptions, "mode")?.current ?? "");
				break;
		}
	}

	/** Whatever changes the mode in a turn, a harness never does more unasked than it was started for. */
	#keepLevel(mode: string): void {
		const { starts, stricter } = HARNESSES[this.harness];
		if (this.#held === "own" || mode === "") return;
		const start = starts[this.#held];
		if (start?.mode === undefined || mode === start.mode || stricter?.includes(mode)) return;
		const level = levelOfMode(this.harness, mode);
		if (level !== undefined && rankOf(level) < rankOf(this.#held)) return;
		const process = this.#process;
		if (process === undefined) return;
		const id = selectIn(this.#options, "mode")?.id ?? "mode";
		this.#set(process, this.#session, id, start.mode).catch(() => this.cancel());
	}

	#stepped(update: Json): Step {
		const call = asText(update.toolCallId);
		const known = this.#newest.get(call);
		const now = Date.now();
		const step: Step = known ?? {
			key: call,
			call,
			title: "",
			kind: "other",
			file: "",
			status: "pending",
			input: undefined,
			changes: "",
			output: "",
			question: undefined,
			refused: false,
			asked: false,
			passed: false,
			isLead: this.#leadSteps.has(call),
			since: now,
			news: now,
		};
		if (this.#leadHttp !== undefined) {
			const before = this.#reported.get(call);
			const news = Object.fromEntries(Object.entries(update).filter(([, value]) => value != null));
			this.#reported.set(call, {
				id: call,
				told: { ...before?.told, ...news, _meta: { ...asRecord(before?.told._meta), ...asRecord(update._meta) } },
				used: before?.used ?? 0,
			});
		}
		const reported = this.#reported.get(call);
		// Told before the call itself comes, or before what it is called with: not shown until it is known who shows it.
		if (reported !== undefined && !step.isLead && !step.passed && isOurs(reported)) this.#hideLead(call, step);
		const wasOver = isOver(step);
		step.news = now;
		step.title = cut(asText(update.title) || step.title || asText(update.name), 1_000);
		// Codex calls an MCP call a command.
		step.kind = asRecord(update._meta).is_mcp_tool_call === true ? "other" : asText(update.kind) || step.kind;
		step.file = asText(asList(update.locations)[0]?.path) || step.file;
		step.status = asText(update.status) || step.status;
		step.input = update.rawInput ?? step.input;
		step.changes = cut(changesOf(update.content), OUTPUT_MAX) || step.changes;
		const more = terminalOf(update);
		const said = contentOf(asList(update.content).filter(({ type }) => type !== "diff"));
		step.output = cut(said || (more && step.output + more) || rawOutputOf(update), OUTPUT_MAX) || step.output;
		if (step.isLead && reported?.used === 0 && isOver(step) && !wasOver) {
			// Pi did none of it: the harness's own step says what came of it.
			this.#newest.set(call, step);
			return this.#again(step);
		}
		if (known === undefined) {
			this.#newest.set(call, step);
			if (!step.isLead) this.#told(step);
		} else if (step.passed && !step.isLead && isOver(step) && !wasOver) return this.#again(step);
		else this.#wake();
		return step;
	}

	/** Questions with fields, in a step of their own. */
	#askFields(request: Json): Promise<Json> {
		if (!this.#isOpen || this.#cancelled) return Promise.resolve({ action: "cancel" });
		const fields =
			request.mode === undefined || request.mode === "form" ? fieldsIn(request.requestedSchema) : undefined;
		if (fields === undefined) return Promise.resolve({ action: "decline" });
		const by = this.#reader.asks(request, this.#session);
		if (by !== undefined) this.own.waits(by, true);
		const step = this.#stepped({
			toolCallId: `fields-${this.#steps.size}-${Date.now()}`,
			title: `${this.#askerOf(request)}${asText(request.message) || "It has a question."}`,
			status: "pending",
		});
		return new Promise((resolve) => {
			const over = (output: string, answer: Json) => {
				step.question = undefined;
				step.asked = true;
				step.status = answer.action === "cancel" ? "cancelled" : "completed";
				step.output = output;
				if (by !== undefined) this.own.waits(by, false);
				resolve(answer);
				this.changed();
				this.#wake();
				this.#awaitQuiet();
			};
			step.question = {
				isOwns: by !== undefined,
				detail: "",
				options: [],
				settle: () => over("", { action: "cancel" }),
				form: {
					fields,
					fill: (given) => {
						const content = given === undefined ? undefined : contentFor(fields, given);
						if (content === undefined) return over("It got no answer.", { action: "decline" });
						const said = fields.flatMap(({ id, title }) =>
							Object.hasOwn(content, id) ? [`${title}: ${[content[id]].flat().join(", ")}`] : [],
						);
						over(cut(said.join("\n"), OUTPUT_MAX), { action: "accept", content });
					},
				},
			};
			this.changed();
			this.#wake();
		});
	}

	/** Who of its own subagents asks, before what it asks. */
	#askerOf(request: Json): string {
		const by = this.#reader.asks(request, this.#session);
		return by === undefined ? "" : `${this.own.of(by)?.name || "A subagent"}: `;
	}

	#ask(request: Json): Promise<string | undefined> {
		if (!this.#isOpen || this.#cancelled) {
			const by = this.#reader.asks(request, this.#session);
			if (by !== undefined)
				this.own.note(
					by,
					"It asked for something while nothing was under way in this chat, so nobody was asked and it got no.",
				);
			return Promise.resolve(undefined);
		}
		const by = this.#reader.asks(request, this.#session);
		const told = asRecord(request.toolCall);
		// One of its own subagents asks: in a step of the chat, that says who.
		const asker = by === undefined ? "" : this.own.of(by)?.name || "A subagent";
		const call = asText(told.toolCallId);
		let step = this.#stepped(
			by === undefined
				? told
				: {
						...told,
						toolCallId: `own-asks-${by}-${call}`,
						title: `${asker}: ${asText(told.title) || asText(told.name) || "a step"}`,
						rawInput: told.rawInput ?? (this.own.inputOf(by, call) || undefined),
						status: "pending",
					},
		);
		if (by !== undefined) this.own.waits(by, true);
		if (step.passed || step.isLead) step = this.#again(step);
		const input = step.input === undefined || JSON.stringify(step.input) === "{}" ? "" : detailOf(step.input);
		const detail = [step.changes, input].filter((text) => text !== "").join("\n\n") || step.output || step.file;
		const isWhole = detail.length <= DETAIL_MAX && detail !== "";
		const { notOnce } = HARNESSES[this.harness];
		const options = asList(request.options)
			.map(({ optionId, name, kind }) => ({ id: asText(optionId), name: asText(name), kind: asText(kind) }))
			// Only for this once: an "always" would change the harness's own rules for good.
			.filter(({ kind }) => (kind === "allow_once" && isWhole) || kind === "reject_once")
			.filter(
				({ id, name, kind }) =>
					kind !== "allow_once" || notOnce?.test(`${id} ${name}`.replaceAll("_", " ")) !== true,
			)
			.map(({ kind, ...option }) => ({ ...option, allows: kind === "allow_once" }));
		return new Promise((resolve) => {
			step.question = {
				isOwns: by !== undefined,
				detail:
					detail === ""
						? "It didn't say what this would do, so it can't be allowed here."
						: isWhole
							? detail
							: `Too long to show whole (${detail.length} characters), so it can't be allowed here.`,
				options,
				settle: (option) => {
					step.question = undefined;
					step.asked = true;
					step.refused = option !== undefined && options.some(({ id, allows }) => id === option && !allows);
					if (by !== undefined) {
						// What comes of it stands in that one's own chat.
						this.own.waits(by, false);
						step.status = option === undefined ? "cancelled" : "completed";
					}
					resolve(option);
					this.changed();
					if (by !== undefined) this.#wake();
					this.#awaitQuiet();
				},
			};
			this.changed();
			this.#wake();
		});
	}
}

/** The commands of `harness` that aren't given from here; those that change its mode only where its own settings say how. */
export const refusedBy = (harness: HarnessId, level: Level): readonly string[] => {
	const { account = [], mode = [] } = HARNESSES[harness].refused ?? {};
	return level === "own" ? account : [...account, ...mode];
};

/** The most models an error names. */
const NAMED_MAX = 8;

/** The models a harness does offer, in words. */
function offers(groups: readonly { readonly id: string; readonly name: string }[]): string {
	const names = groups.filter(({ id }) => id !== BY_ITSELF).map(({ name }) => name);
	if (names.length === 0) return "It named no other models.";
	const more = names.length > NAMED_MAX ? `, and ${names.length - NAMED_MAX} more` : "";
	return `It offers: ${names.slice(0, NAMED_MAX).join(", ")}${more}.`;
}

/** What a step was asked to do, as a person reads it: a command and where it runs, anything else as JSON. */
export function detailOf(input: unknown): string {
	const { command, cwd, description: _description, ...rest } = asRecord(input);
	if (typeof command !== "string" || Object.keys(rest).length > 0) return JSON.stringify(input, null, 2);
	return typeof cwd === "string" ? `${command}\n\n(in ${cwd})` : command;
}
