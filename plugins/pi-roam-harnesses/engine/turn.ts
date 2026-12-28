// One conversation's harness: its process, its session and the turn under way, which stays open while Pi asks for it in
// pieces. A piece ends where the harness starts a step (a tool call); the step tool (`step.ts`) shows that step until it
// is over, and Pi's next request goes on with the same turn. Knows nothing of Pi.
//
// A step is told once it says what it does: harnesses name a call first ("Terminal") and its command a moment later. One
// shown so far may have to let another be seen: a harness's own subagent works on while its commands ask. Such a step is
// passed, and told once more, as a new one, when it is over or asks itself.

import { AcpProcess, asList, asRecord, asText, initialize, type Json } from "../acp/acp.ts";
import type { Launch } from "../acp/launch.ts";
import { changesOf, contentOf, rawOutputOf, terminalOf } from "../acp/told.ts";
import { HARNESSES, type HarnessId } from "../harnesses.ts";

/** What a harness asks before a step. */
export type Question = {
	/** All it says the step would do. */
	readonly detail: string;
	readonly options: readonly { readonly id: string; readonly name: string; readonly allows: boolean }[];
	settle(option: string | undefined): void;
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
	readonly since: number;
	news: number;
};

export type TurnEvent =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "thought"; readonly text: string }
	| { readonly kind: "step"; readonly step: Step }
	| { readonly kind: "done"; readonly reason: string }
	| { readonly kind: "failed"; readonly error: Error };

/** The longest question a person is asked: what can't be read whole can't be allowed. */
export const DETAIL_MAX = 60_000;
/** The most of a step's output that is kept. */
const OUTPUT_MAX = 100_000;
/** How long a stopped turn may take to end before its process is ended. */
const STOP_MS = 10_000;
/** How long a process stays with nothing asked of it: its session is opened again by its id. */
const IDLE_MS = 60_000;
/** How long a call without news counts as told, and how long one without words is waited for. */
const TOLD_MS = 250;
const WORDLESS_MS = 2_000;
/** How long a step is shown before one that started meanwhile may be seen. */
const SHOWN_MS = 10_000;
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
	/** Whether it was started so that it asks before it acts. */
	readonly asks: boolean;
	readonly #folder: string;
	readonly #launch: Launch;
	#process: AcpProcess | undefined;
	#session = "";
	#running = false;
	#cancelled = false;
	#events: TurnEvent[] = [];
	/** The newest step of each of the harness's calls, by the call's id; every step, by its key. */
	readonly #newest = new Map<string, Step>();
	readonly #steps = new Map<string, Step>();
	readonly #wakes = new Set<() => void>();
	#ended: Promise<void> = Promise.resolve();
	#over: () => void = () => {};
	#idle: NodeJS.Timeout | undefined;

	constructor(harness: HarnessId, asks: boolean, folder: string, launch: Launch) {
		this.harness = harness;
		this.asks = asks;
		this.#folder = folder;
		this.#launch = launch;
	}

	get running(): boolean {
		return this.#running;
	}

	/** Whether there is news to come, or some nobody read: a turn may end while Pi still shows its last step. */
	get unread(): boolean {
		return this.#running || this.#events.length > 0;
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
		const process: AcpProcess = new AcpProcess(
			this.harness,
			this.#folder,
			{
				update: (update) => this.#update(update),
				permission: (request) => this.#ask(request),
				exited: () => {
					if (this.#process === process) this.#process = undefined;
				},
			},
			this.#launch,
		);
		this.#process = process;
		try {
			const capabilities = asRecord((await initialize(process)).agentCapabilities);
			const where = { cwd: process.folder ?? this.#folder, mcpServers: [] };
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
			if (this.asks) await this.#askFirst(process, id, opened.configOptions);
			this.#session = id;
			return { session: id, fresh };
		} catch (error) {
			process.close();
			if (this.#process === process) this.#process = undefined;
			throw error;
		}
	}

	/** Puts the harness in its mode that asks; one that doesn't offer it isn't started. */
	async #askFirst(process: AcpProcess, sessionId: string, options: unknown): Promise<void> {
		const { title, asking } = HARNESSES[this.harness];
		const mode = asList(options).find(({ id, category }) => id === "mode" || category === "mode");
		const offered = asList(mode?.options).flatMap((one) =>
			Array.isArray(one.options) ? asList(one.options) : [one],
		);
		if (mode === undefined || !offered.some(({ value }) => value === asking.mode))
			throw new Error(
				`${title} doesn't offer its mode that asks before it acts, so it wasn't started. Its version may be too new or too old for this plugin.`,
			);
		// Set also when it says it is in it: a resumed session may tell the mode it starts with.
		await process.request("session/set_config_option", { sessionId, configId: mode.id, value: asking.mode });
	}

	/** Starts a turn; `over` hears its end. */
	start(text: string, over: () => void): void {
		this.#events = [];
		this.#newest.clear();
		this.#steps.clear();
		this.#running = true;
		this.#cancelled = false;
		this.#over = over;
		this.#ended = this.#turn(text);
	}

	async #turn(text: string): Promise<void> {
		const look = setInterval(() => this.#wake(), LOOK_MS);
		let event: TurnEvent;
		try {
			if (this.#process === undefined) throw new Error(`${HARNESSES[this.harness].title} ended.`);
			const { stopReason } = await this.#process.request("session/prompt", {
				sessionId: this.#session,
				prompt: [{ type: "text", text }],
			});
			event = { kind: "done", reason: asText(stopReason) };
		} catch (error) {
			event = { kind: "failed", error: error instanceof Error ? error : new Error(String(error)) };
		}
		clearInterval(look);
		this.#running = false;
		for (const step of this.#newest.values()) {
			step.question?.settle(undefined);
			if (!isOver(step)) step.status = "cancelled";
		}
		this.#events.push(event);
		this.#over();
		this.#wake();
		this.#idle = setTimeout(() => this.close(), IDLE_MS);
		this.#idle.unref();
	}

	/** Asks the harness to end the turn under way and waits until it did; one that doesn't is ended itself. */
	async cancel(): Promise<void> {
		if (!this.#running) return;
		this.#cancelled = true;
		for (const step of this.#newest.values()) step.question?.settle(undefined);
		this.#process?.notify("session/cancel", { sessionId: this.#session });
		const late = setTimeout(() => this.close(), STOP_MS);
		await this.#ended;
		clearTimeout(late);
	}

	/** Ends the process; its session can be opened again. */
	close(): void {
		clearTimeout(this.#idle);
		const process = this.#process;
		this.#process = undefined;
		this.#session = "";
		process?.close();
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

	async next(signal: AbortSignal | undefined): Promise<TurnEvent> {
		await this.until(() => {
			const [event] = this.#events;
			return event !== undefined && (event.kind !== "step" || isTold(event.step, Date.now()));
		}, signal);
		return this.#events.shift()!;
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
		return this.#events.some((event) => event.kind === "step" && (long || event.step.question !== undefined));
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

	#update(update: Json): void {
		// Between turns a harness only tells of itself, or replays what is known.
		if (!this.#running) return;
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
			case "agent_thought_chunk":
				if (text === "") break;
				this.#events.push({ kind: update.sessionUpdate === "agent_message_chunk" ? "text" : "thought", text });
				this.#wake();
				break;
			case "tool_call":
			case "tool_call_update":
				this.#stepped(update);
				break;
			case "current_mode_update":
				this.#keepAsking(asText(update.currentModeId));
				break;
			case "config_option_update":
				this.#keepAsking(asText(asList(update.configOptions).find(({ id }) => id === "mode")?.currentValue));
				break;
		}
	}

	/** Whatever changes the mode in a turn, a harness that is to ask goes on asking. */
	#keepAsking(mode: string): void {
		const { asking } = HARNESSES[this.harness];
		if (!this.asks || mode === "" || mode === asking.mode) return;
		const params = { sessionId: this.#session, configId: "mode", value: asking.mode };
		this.#process?.request("session/set_config_option", params).catch(() => this.cancel());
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
			since: now,
			news: now,
		};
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
		if (known === undefined) {
			this.#newest.set(call, step);
			this.#told(step);
		} else if (step.passed && isOver(step) && !wasOver) return this.#again(step);
		else this.#wake();
		return step;
	}

	#ask(request: Json): Promise<string | undefined> {
		if (!this.#running || this.#cancelled) return Promise.resolve(undefined);
		let step = this.#stepped(asRecord(request.toolCall));
		if (step.passed) step = this.#again(step);
		const input = step.input === undefined || JSON.stringify(step.input) === "{}" ? "" : detailOf(step.input);
		const detail = [step.changes, input].filter((text) => text !== "").join("\n\n") || step.output || step.file;
		const isWhole = detail.length <= DETAIL_MAX && detail !== "";
		const options = asList(request.options)
			.map(({ optionId, name, kind }) => ({ id: asText(optionId), name: asText(name), kind: asText(kind) }))
			// Only for this once: an "always" would change the harness's own rules for good.
			.filter(({ kind }) => (kind === "allow_once" && isWhole) || kind === "reject_once")
			.map(({ kind, ...option }) => ({ ...option, allows: kind === "allow_once" }));
		return new Promise((resolve) => {
			step.question = {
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
					resolve(option);
				},
			};
			this.#wake();
		});
	}
}

/** What a step was asked to do, as a person reads it: a command and where it runs, anything else as JSON. */
export function detailOf(input: unknown): string {
	const { command, cwd, description: _description, ...rest } = asRecord(input);
	if (typeof command !== "string" || Object.keys(rest).length > 0) return JSON.stringify(input, null, 2);
	return typeof cwd === "string" ? `${command}\n\n(in ${cwd})` : command;
}
