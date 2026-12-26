// One conversation as it runs: its harness process (started at the first prompt, resumed by its session id later,
// ended after a while idle), the turn under way, and the lines it made. It knows nothing of Pi: `changed` tells its
// owner that `now` answers something new, `keep` what to store.

import {
	type Conversation,
	type Entry,
	type Permission,
	type Setting,
	type Status,
	TOOL_KINDS,
	type ToolKind,
} from "../contract.ts";
import { HARNESSES, type HarnessId } from "../harnesses.ts";
import { AcpError, AcpProcess, asList, asRecord, asText, explained, initialize, type Json, signedOut } from "./acp.ts";
import { type Launch, launchHere } from "./launch.ts";

/** What is stored of a conversation. */
export type Saved = {
	readonly harness: HarnessId;
	/** The machine it works on (its thing's id); absent: This device. */
	readonly machine?: string | undefined;
	readonly folder: string;
	/** The harness's id of the session; `""` before the first turn. */
	readonly session: string;
	readonly turn: number;
	readonly error: string;
	readonly entries: Entry[];
	/** As last offered: shown before the harness runs again. */
	readonly settings: Setting[];
	/** The values chosen here, by setting: set again on a session started or resumed. */
	readonly chosen: Record<string, string>;
};

export type RunOwner = { changed(): void; keep(saved: Saved): void };

/** The most lines kept; the oldest go first (the harness keeps its own history). */
const ENTRIES_MAX = 1_000;
/** The longest text of one line, and of a tool's output. */
const TEXT_MAX = 100_000;
const OUTPUT_MAX = 8_000;
/** The longest question shown. One longer can't be read whole, so it can only be refused. */
export const DETAIL_MAX = 60_000;
/** How long an idle harness process is kept. */
const IDLE_MS = 5 * 60_000;
/** How long a stopped turn may take to end before its process is ended. */
const STOP_MS = 10_000;
/** How often a running turn's lines are stored. */
const SAVE_MS = 2_000;

/** Stored as the error of a turn while it runs: what is read when nothing was left to store its end. */
const interrupted = (harness: HarnessId) =>
	`${HARNESSES[harness].title} was cut off: Pi or this plugin stopped while it worked. What it said last may be missing. Send a message to go on.`;

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);

/** ACP's tool statuses in our words: `in_progress`, `completed` and `failed` become running, done and error. */
function toolState(raw: string): string {
	switch (raw) {
		case "in_progress":
			return "running";
		case "completed":
			return "done";
		case "failed":
			return "error";
		default:
			return raw;
	}
}

/** ACP's tool kind, as our `ToolKind`: anything else is `other`. */
function toolKindOf(raw: unknown): ToolKind {
	const kind = asText(raw);
	return (TOOL_KINDS as readonly string[]).includes(kind) ? (kind as ToolKind) : "other";
}

/** What a call's content says: its texts, and each change as its file with the lines taken out and put in. */
function contentOf(content: unknown): string {
	return asList(content)
		.map((one) => (one.type === "diff" ? diffOf(one) : asText(asRecord(one.content).text)))
		.filter((text) => text !== "")
		.join("\n");
}

function diffOf({ path, oldText, newText }: Json): string {
	const lines = (text: string, sign: string) =>
		text === ""
			? []
			: text
					.replace(/\n$/, "")
					.split("\n")
					.map((line) => `${sign} ${line}`);
	return [asText(path), ...lines(asText(oldText), "-"), ...lines(asText(newText), "+")].join("\n");
}

/**
 * All a question says its call would do: its input, else its content (Codex tells a file change so), each as the call
 * itself told it when the question leaves it out, else the files it names.
 */
function detailOf(call: Json, told: Json): string {
	const input = call.rawInput ?? told.rawInput;
	if (input !== undefined && JSON.stringify(input) !== "{}") return JSON.stringify(input, null, 2);
	const content = contentOf(call.content) || contentOf(told.content);
	if (content !== "") return content;
	const files = asList(call.locations ?? told.locations).map(({ path }) => asText(path));
	return [...files, "It didn't say more about what this would do."].join("\n");
}

/** `entries` once nothing runs: a call left open was cut with its turn. */
function ended(entries: Entry[]): Entry[] {
	const open = (entry: Entry) => entry.kind === "tool" && ["pending", "running", "in_progress"].includes(entry.status);
	return entries.some(open)
		? entries.map((entry) => (open(entry) ? { ...entry, status: "cancelled" } : entry) as Entry)
		: entries;
}

/** A conversation stored and not running, as people see it. */
export function resting({ harness, machine = "", folder, turn, error, entries, settings }: Saved): Conversation {
	return { harness, machine, folder, status: "idle", turn, error, entries: ended(entries), permissions: [], settings };
}

export class ConversationRun {
	readonly #owner: RunOwner;
	#saved: Saved;
	#entries: Entry[];
	#status: Status = "idle";
	#process: AcpProcess | undefined;
	#questions = new Map<string, { readonly shown: Permission; settle(option: string | undefined): void }>();
	#nextQuestion = 0;
	#stopping = false;
	#closed = false;
	/** While a session loads: the history it replays is already in `#entries`. */
	#loading = false;
	#idle: NodeJS.Timeout | undefined;
	#saving: NodeJS.Timeout | undefined;
	/** What each call of this turn told of itself, whole, by its id: a question may leave it out. */
	readonly #told = new Map<string, Json>();

	constructor(saved: Saved, owner: RunOwner) {
		this.#saved = saved;
		this.#entries = [...ended(saved.entries)];
		this.#owner = owner;
	}

	get now(): Conversation {
		const { harness, machine = "", folder, turn, error, settings } = this.#saved;
		return {
			harness,
			machine,
			folder,
			status: this.#questions.size > 0 ? "waiting" : this.#status,
			turn,
			error,
			entries: this.#entries,
			permissions: [...this.#questions.values()].map(({ shown }) => shown),
			settings,
		};
	}

	get busy(): boolean {
		return this.#status !== "idle";
	}

	/** Starts a turn (the caller checked `busy`); answers its number, and `done` when it ended. */
	prompt(text: string, launch: Launch = launchHere): { readonly turn: number; readonly done: Promise<void> } {
		clearTimeout(this.#idle);
		this.#stopping = false;
		this.#add({ kind: "user", text });
		this.#status = "starting";
		this.#store({ turn: this.#saved.turn + 1, error: "" });
		return { turn: this.#saved.turn, done: this.#turn(text, launch) };
	}

	stop(): void {
		if (!this.busy || this.#stopping) return;
		this.#stopping = true;
		this.#cancelQuestions();
		const process = this.#process;
		if (this.#status === "starting" || process === undefined) {
			this.#drop();
			return;
		}
		process.notify("session/cancel", { sessionId: this.#saved.session });
		// An agent that doesn't end its turn is ended itself: Stop always stops.
		setTimeout(() => {
			if (this.#stopping && this.#process === process) this.#drop();
		}, STOP_MS).unref();
	}

	/** Answers question `id`; false: it isn't asked, or doesn't offer `option`. */
	answer(id: string, option: string): boolean {
		const question = this.#questions.get(id);
		if (question === undefined || !question.shown.options.some((one) => one.id === option)) return false;
		this.#questions.delete(id);
		question.settle(option);
		this.#owner.changed();
		return true;
	}

	/** Sets a setting; false: it isn't offered. Without a process it is set when one starts. */
	async configure(id: string, value: string): Promise<boolean> {
		const setting = this.#saved.settings.find((one) => one.id === id);
		if (setting === undefined || !setting.options.some((one) => one.value === value)) return false;
		if (this.#process !== undefined && this.#status !== "starting") await this.#set(this.#process, id, value);
		else {
			const settings = this.#saved.settings.map((one) => (one.id === id ? { ...one, value } : one));
			this.#saved = { ...this.#saved, settings };
		}
		this.#store({ chosen: { ...this.#saved.chosen, [id]: value } });
		return true;
	}

	/** Ends the process and tells nothing more. */
	close(): void {
		this.#closed = true;
		clearTimeout(this.#idle);
		clearTimeout(this.#saving);
		this.#cancelQuestions();
		this.#drop();
	}

	async #turn(text: string, launch: Launch): Promise<void> {
		let error = "";
		try {
			const process = this.#process ?? (await this.#start(launch));
			this.#status = "working";
			this.#owner.changed();
			const { stopReason } = await process.request("session/prompt", {
				sessionId: this.#saved.session,
				prompt: [{ type: "text", text }],
			});
			if (stopReason !== "end_turn") this.#entries = ended(this.#entries);
			if (stopReason === "cancelled") this.#add({ kind: "notice", text: "Stopped." });
			else if (stopReason !== "end_turn") this.#add({ kind: "notice", text: `Ended: ${asText(stopReason)}` });
		} catch (caught) {
			this.#entries = ended(this.#entries);
			if (this.#stopping) this.#add({ kind: "notice", text: "Stopped." });
			else error = explained(this.#saved.harness, caught);
		}
		this.#cancelQuestions();
		this.#stopping = false;
		this.#status = "idle";
		this.#told.clear();
		this.#store({ error });
		if (this.#closed) return;
		this.#idle = setTimeout(() => this.#drop(), IDLE_MS);
		this.#idle.unref();
	}

	/**
	 * Starts the harness and its session: the stored one resumed (or loaded, when the harness can't resume), a new one
	 * when there is none, the harness can do neither, or it lost it.
	 */
	async #start(launch: Launch): Promise<AcpProcess> {
		const { harness, folder, session } = this.#saved;
		const { title } = HARNESSES[harness];
		const process: AcpProcess = new AcpProcess(
			harness,
			folder,
			{
				update: (update) => this.#update(update),
				permission: (request) => this.#ask(request),
				exited: () => {
					if (this.#process === process) this.#process = undefined;
				},
			},
			launch,
		);
		this.#process = process;
		try {
			const capabilities = asRecord((await initialize(process)).agentCapabilities);
			const resumes = Object.hasOwn(asRecord(capabilities.sessionCapabilities), "resume");
			const loads = capabilities.loadSession === true;
			const where = { cwd: process.folder ?? folder, mcpServers: [] };
			let opened: Json | undefined;
			if (session !== "" && !resumes && !loads)
				this.#add({ kind: "notice", text: `${title} can't resume a conversation: it starts afresh.` });
			else if (session !== "") {
				try {
					if (resumes) opened = await process.request("session/resume", { sessionId: session, ...where });
					else {
						this.#loading = true;
						opened = await process.request("session/load", { sessionId: session, ...where });
					}
				} catch (error) {
					// Signed out is said as such; anything else the harness refuses means it lost the session.
					if (!(error instanceof AcpError) || signedOut(error)) throw error;
					this.#add({ kind: "notice", text: `${title} no longer has this conversation: it starts afresh.` });
				} finally {
					this.#loading = false;
				}
			}
			if (opened === undefined) {
				opened = await process.request("session/new", where);
				this.#store({ session: asText(opened.sessionId) });
			}
			this.#offered(opened.configOptions);
			// The model first: it decides which thinking levels there are.
			const chosen = Object.entries(this.#saved.chosen).sort(
				([a], [b]) => Number(b === "model") - Number(a === "model"),
			);
			for (const [id, value] of chosen) {
				const setting = this.#saved.settings.find((one) => one.id === id);
				if (setting === undefined || setting.value === value) continue;
				if (setting.options.some((one) => one.value === value)) await this.#set(process, id, value);
				else this.#add({ kind: "notice", text: `${title} doesn't offer ${setting.name} "${value}" now.` });
			}
			return process;
		} catch (error) {
			if (this.#process === process) this.#process = undefined;
			process.close();
			throw error;
		}
	}

	async #set(process: AcpProcess, id: string, value: string): Promise<void> {
		const { configOptions } = await process.request("session/set_config_option", {
			sessionId: this.#saved.session,
			configId: id,
			value,
		});
		this.#offered(configOptions);
	}

	/** Takes the settings as the harness lists them. */
	#offered(options: unknown): void {
		if (!Array.isArray(options)) return;
		const settings = asList(options)
			.filter(({ type }) => type === "select")
			.map((option) => ({
				id: asText(option.id),
				name: asText(option.name),
				value: asText(option.currentValue),
				// A group of options holds its own.
				options: asList(option.options)
					.flatMap((one) => (Array.isArray(one.options) ? asList(one.options) : [one]))
					.map(({ value, name }) => ({ value: asText(value), name: asText(name) || asText(value) })),
			}));
		this.#saved = { ...this.#saved, settings };
		this.#owner.changed();
	}

	#update(update: Json): void {
		if (this.#loading && update.sessionUpdate !== "config_option_update") return;
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				this.#said("agent", asText(asRecord(update.content).text));
				break;
			case "agent_thought_chunk":
				this.#said("thought", asText(asRecord(update.content).text));
				break;
			case "tool_call":
			case "tool_call_update":
				this.#tool(update);
				break;
			case "config_option_update":
				this.#offered(update.configOptions);
				break;
		}
	}

	#said(kind: "agent" | "thought", text: string): void {
		if (text === "") return;
		const last = this.#entries.at(-1);
		if (last?.kind !== kind) this.#add({ kind, text: cut(text, TEXT_MAX) });
		else if (last.text.length < TEXT_MAX)
			this.#entries = [...this.#entries.slice(0, -1), { kind, text: cut(last.text + text, TEXT_MAX) }];
		this.#changed();
	}

	#tool(update: Json): void {
		const call = asText(update.toolCallId);
		const at = this.#entries.findLastIndex((entry) => entry.kind === "tool" && entry.call === call);
		const before = this.#entries[at];
		const was = before?.kind === "tool" ? before : undefined;
		const output = contentOf(update.content);
		const { rawInput, content, locations } = update;
		const news = Object.entries({ rawInput, content, locations }).filter(([, value]) => value !== undefined);
		this.#told.set(call, { ...this.#told.get(call), ...Object.fromEntries(news) });
		// What it was asked, as the harness wrote it: kept while the updates that follow leave it out.
		const input = update.rawInput === undefined ? "" : cut(JSON.stringify(update.rawInput, null, 2), OUTPUT_MAX);
		const asked = input || was?.input;
		const next: Entry = {
			kind: "tool",
			call,
			title: cut(asText(update.title) || was?.title || asText(update.name), 1_000),
			tool: update.kind === undefined ? (was?.tool ?? "other") : toolKindOf(update.kind),
			status: toolState(asText(update.status)) || was?.status || "pending",
			output: cut(output, OUTPUT_MAX) || was?.output || "",
			...(asked === undefined ? {} : { input: asked }),
		};
		if (at < 0) this.#add(next);
		else this.#entries = this.#entries.with(at, next);
		this.#changed();
	}

	#ask(request: Json): Promise<string | undefined> {
		if (this.#stopping || this.#closed) return Promise.resolve(undefined);
		const call = asRecord(request.toolCall);
		const input = detailOf(call, this.#told.get(asText(call.toolCallId)) ?? {});
		const whole = input.length <= DETAIL_MAX;
		const options = asList(request.options)
			.map(({ optionId, name, kind }) => ({
				id: asText(optionId),
				name: asText(name),
				allows: !asText(kind).startsWith("reject"),
			}))
			// What a person can't read whole, they can't allow.
			.filter(({ allows }) => whole || !allows);
		const id = String(++this.#nextQuestion);
		const detail = whole
			? input
			: `Too long to show whole (${input.length} characters), so it can't be allowed here.`;
		const shown = { id, title: cut(asText(call.title) || asText(call.name), 1_000), detail, options };
		return new Promise((settle) => {
			this.#questions.set(id, { shown, settle });
			this.#owner.changed();
		});
	}

	#cancelQuestions(): void {
		for (const { settle } of this.#questions.values()) settle(undefined);
		this.#questions.clear();
	}

	#add(entry: Entry): void {
		this.#entries = [...this.#entries, entry].slice(-ENTRIES_MAX);
	}

	/** New lines of the running turn: told now, stored soon, so a restart loses little of them. */
	#changed(): void {
		this.#owner.changed();
		if (this.#closed) return;
		this.#saving ??= setTimeout(() => this.#store({}), SAVE_MS);
		this.#saving.unref();
	}

	#store(change: Partial<Saved>): void {
		clearTimeout(this.#saving);
		this.#saving = undefined;
		this.#saved = { ...this.#saved, ...change, entries: this.#entries };
		if (this.#closed) return;
		this.#owner.keep(this.busy ? { ...this.#saved, error: interrupted(this.#saved.harness) } : this.#saved);
		this.#owner.changed();
	}

	#drop(): void {
		const process = this.#process;
		this.#process = undefined;
		process?.close();
	}
}
