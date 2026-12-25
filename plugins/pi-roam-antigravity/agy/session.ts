// One of Pi's conversations in Antigravity: its `agy acp` process and session, the bridge with Pi's tools, and the
// turn under way. A turn is Antigravity's whole loop. Pi asks for it in pieces: a piece ends where Antigravity calls
// Pi's tools (the calls stay open), and Pi's next request, with their results, goes on with the same turn.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AcpProcess, asList, asRecord, asText, initialize, type Json } from "./acp.ts";
import {
	type BridgeCall,
	type BridgedTool,
	type BridgeResult,
	failed,
	SERVER,
	ToolBridge,
	WAIT_TOOL,
} from "./bridge.ts";
import { optionOf } from "./model.ts";

/** Tokens of one model call, or of all calls of a turn so far. */
export type Tokens = {
	readonly input: number;
	readonly output: number;
	readonly cached: number;
	readonly thought: number;
};

/** What a turn tells, in order. */
export type TurnEvent =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "thought"; readonly text: string }
	| { readonly kind: "usage"; readonly tokens: Tokens }
	| { readonly kind: "call"; readonly call: BridgeCall }
	| { readonly kind: "done"; readonly reason: string }
	| { readonly kind: "failed"; readonly error: Error };

export type TurnSettings = {
	readonly model: string;
	readonly level: string | undefined;
	readonly tools: readonly BridgedTool[];
	readonly instructions: string;
};

/** How long `agy` stays with nothing asked of it, and with a call open. */
const IDLE_MS = 5 * 60_000;
const OPEN_MS = 60 * 60_000;
/** How often a turn that ended because its own tool was refused is sent on. */
const NUDGES_MAX = 3;
const NUDGE =
	`That tool of yours is refused here. Do it with the "${SERVER}" MCP tools instead, or, if they can't, answer ` +
	"without it. Don't mention this note.";
const NO_TOKENS: Tokens = { input: 0, output: 0, cached: 0, thought: 0 };

export class AntigravitySession {
	/** The answer Antigravity gave last, by its id in Pi's transcript; `""`: none its session remembers. */
	last = "";
	readonly #folder = mkdtempSync(join(tmpdir(), "pi-antigravity-"));
	readonly #closed: () => void;
	#agy: AcpProcess | undefined;
	#bridge: ToolBridge | undefined;
	#id = "";
	#options: unknown;
	#offered = "";
	#events: TurnEvent[] = [];
	/** The calls Pi was told of. */
	readonly #handed = new Set<string>();
	#wake: (() => void) | undefined;
	#running = false;
	#refused = false;
	#counted = NO_TOKENS;
	#timer: NodeJS.Timeout | undefined;

	/** `closed` hears that the session can't go on: a later request starts another. */
	constructor(closed: () => void) {
		this.#closed = closed;
	}

	/** Whether a turn is under way (maybe waiting for Pi's tools). */
	get running(): boolean {
		return this.#running;
	}

	/** The calls handed to Pi and waiting for their results. */
	get waiting(): string[] {
		return this.#bridge?.waiting.filter((id) => this.#handed.has(id)) ?? [];
	}

	/** Starts a turn with `prompt`. */
	async start(prompt: Json[], settings: TurnSettings): Promise<void> {
		clearTimeout(this.#timer);
		// A call Antigravity stopped waiting for is told in the prompt.
		this.resume(new Map());
		this.#events = [];
		this.#counted = NO_TOKENS;
		this.#refused = false;
		await this.#ready(settings);
		await this.#choose("model", settings.model);
		if (settings.level !== undefined) await this.#choose("thought_level", settings.level);
		// Asks before its own tools act: `#allow` answers.
		await this.#choose("mode", "default");
		this.#running = true;
		void this.#turn(prompt);
	}

	/** Gives the open calls their results; one without a result fails. */
	resume(results: ReadonlyMap<string, BridgeResult>): void {
		clearTimeout(this.#timer);
		for (const id of this.waiting)
			this.#bridge?.settle(id, results.get(id) ?? failed("Pi has no result for this call."));
	}

	/** The next event, once there is one. */
	async next(signal: AbortSignal | undefined): Promise<TurnEvent> {
		while (this.#events.length === 0) {
			signal?.throwIfAborted();
			await this.#news(signal);
		}
		const event = this.#events.shift()!;
		if (event.kind === "call") this.#handed.add(event.call.id);
		return event;
	}

	/** The further calls told within `ms`: Antigravity makes several at once. */
	async moreCalls(ms: number): Promise<BridgeCall[]> {
		await new Promise((resolve) => setTimeout(resolve, ms));
		const calls = this.#events.flatMap((event) => (event.kind === "call" ? [event.call] : []));
		this.#events = this.#events.filter(({ kind }) => kind !== "call");
		for (const { id } of calls) this.#handed.add(id);
		return calls;
	}

	/** Keeps the session for a next request, for a while. */
	rest(): void {
		clearTimeout(this.#timer);
		const open = this.#running;
		// Resumed by its id when `agy` ended while idle; an open call can't outlive it.
		this.#timer = setTimeout(() => (open ? this.close() : this.#stop()), open ? OPEN_MS : IDLE_MS);
		this.#timer.unref();
	}

	/** Ends it for good. */
	close(): void {
		clearTimeout(this.#timer);
		if (this.#running) this.#agy?.notify("session/cancel", { sessionId: this.#id });
		this.#running = false;
		this.#stop();
		this.#tell({ kind: "failed", error: new Error("The Antigravity session was closed.") });
		rmSync(this.#folder, { recursive: true, force: true });
		this.#closed();
	}

	/** `agy` running with this session open and these tools: started, or resumed when it ended or the tools changed. */
	async #ready({ tools, instructions }: TurnSettings): Promise<void> {
		const offered = JSON.stringify(tools);
		if (this.#agy !== undefined && offered === this.#offered) return;
		this.#stop();
		const bridge = new ToolBridge((call) => this.#tell({ kind: "call", call }));
		bridge.tools = tools;
		this.#bridge = bridge;
		const agy: AcpProcess = new AcpProcess(this.#folder, {
			update: (update) => this.#update(update),
			permission: async (request) => this.#allow(request),
			exited: () => {
				if (this.#agy === agy) this.#agy = undefined;
				bridge.close();
			},
		});
		this.#agy = agy;
		this.#offered = offered;
		await initialize(agy);
		const opening = {
			cwd: this.#folder,
			mcpServers: tools.length === 0 ? [] : [await bridge.start()],
			_meta: { antigravity: { systemPrompt: { append: instructions }, eagerMcpServers: [SERVER] } },
		};
		const opened =
			this.#id === ""
				? await agy.request("session/new", opening)
				: await agy.request("session/resume", { sessionId: this.#id, ...opening });
		if (this.#id === "") this.#id = asText(opened.sessionId);
		this.#options = opened.configOptions;
	}

	async #choose(category: string, value: string): Promise<void> {
		const option = optionOf(this.#options, category);
		if (option === undefined || option.value === value) return;
		if (!option.values.some((one) => one.value === value)) {
			if (category !== "model") return;
			throw new Error(
				`Antigravity doesn't offer ${value} to this account now. Refresh its models and choose another.`,
			);
		}
		const { configOptions } = await this.#agy!.request("session/set_config_option", {
			sessionId: this.#id,
			configId: option.id,
			value,
		});
		this.#options = configOptions;
	}

	async #turn(prompt: Json[]): Promise<void> {
		try {
			let next = prompt;
			for (let nudges = 0; ; nudges++) {
				this.#refused = false;
				this.#counted = NO_TOKENS;
				const agy = this.#agy;
				if (agy === undefined) throw new Error("The Antigravity CLI ended.");
				const { stopReason } = await agy.request("session/prompt", { sessionId: this.#id, prompt: next });
				if (!this.#running) return;
				// A refusal of its own tool ends Antigravity's turn there.
				if (stopReason === "end_turn" && this.#refused && nudges < NUDGES_MAX) {
					next = [{ type: "text", text: NUDGE }];
					continue;
				}
				this.#running = false;
				return this.#tell({ kind: "done", reason: asText(stopReason) });
			}
		} catch (error) {
			if (!this.#running) return;
			this.#running = false;
			this.#tell({ kind: "failed", error: error instanceof Error ? error : new Error(String(error)) });
		}
	}

	/** Lets Pi's tools through (Pi decides on each itself) and refuses what Antigravity's own would do. */
	#allow(request: Json): string | undefined {
		const { name, rawInput } = asRecord(request.toolCall);
		const input = asRecord(rawInput);
		const tool =
			name === "call_mcp_tool" && input.ServerName === SERVER
				? asText(input.ToolName)
				: asText(name).startsWith(`mcp_${SERVER}_`)
					? asText(name).slice(`mcp_${SERVER}_`.length)
					: undefined;
		const ours = tool === WAIT_TOOL || this.#bridge?.tools.some((one) => one.name === tool) === true;
		if (!ours) this.#refused = true;
		const wanted = ours ? "allow_once" : "reject_once";
		const option = asList(request.options).find(({ kind }) => kind === wanted);
		return option === undefined ? undefined : asText(option.optionId);
	}

	#update(update: Json): void {
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				this.#refused = false;
				if (text !== "") this.#tell({ kind: "text", text });
				break;
			case "agent_thought_chunk":
				if (text !== "") this.#tell({ kind: "thought", text });
				break;
			case "config_option_update":
				this.#options = update.configOptions;
				break;
			case "usage_update": {
				const usage = asRecord(asRecord(asRecord(update._meta).antigravity).turnUsage);
				if (typeof usage.inputTokens !== "number") break;
				// The turn's sum so far: this call's share is what it grew by.
				const now: Tokens = {
					input: count(usage.inputTokens),
					output: count(usage.outputTokens),
					cached: count(usage.cachedReadTokens),
					thought: count(usage.thoughtTokens),
				};
				const before = this.#counted;
				this.#counted = now;
				const tokens = {
					input: now.input - before.input,
					output: now.output - before.output,
					cached: now.cached - before.cached,
					thought: now.thought - before.thought,
				};
				this.#tell({ kind: "usage", tokens });
				break;
			}
		}
	}

	#tell(event: TurnEvent): void {
		this.#events.push(event);
		this.#wake?.();
	}

	/** Until an event comes or `signal` aborts. */
	#news(signal: AbortSignal | undefined): Promise<void> {
		return new Promise((resolve) => {
			const wake = () => {
				this.#wake = undefined;
				signal?.removeEventListener("abort", wake);
				resolve();
			};
			this.#wake = wake;
			signal?.addEventListener("abort", wake, { once: true });
		});
	}

	#stop(): void {
		const agy = this.#agy;
		this.#agy = undefined;
		agy?.close();
		this.#bridge?.close();
		this.#bridge = undefined;
	}
}

const count = (value: unknown) => (typeof value === "number" ? value : 0);
