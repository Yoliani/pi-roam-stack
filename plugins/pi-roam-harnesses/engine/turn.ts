// SPIKE. One turn of a harness, kept open while Pi asks for it in pieces: a piece ends where the harness starts a tool
// call, Pi's step tool shows that call until it is over, and Pi's next request goes on with the same turn.

import { AcpProcess, asList, asRecord, asText, initialize, type Json } from "../acp/acp.ts";
import type { Launch } from "../acp/launch.ts";
import { HARNESSES, type HarnessId } from "../harnesses.ts";

export type Question = {
	readonly title: string;
	readonly detail: string;
	readonly options: readonly { readonly id: string; readonly name: string; readonly allows: boolean }[];
	settle(option: string | undefined): void;
};

/** A tool call of the harness, as it told it so far. */
export type Step = {
	readonly id: string;
	title: string;
	kind: string;
	status: string;
	input: unknown;
	output: string;
	question: Question | undefined;
};

export type TurnEvent =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "thought"; readonly text: string }
	| { readonly kind: "step"; readonly step: Step }
	| { readonly kind: "done"; readonly reason: string }
	| { readonly kind: "failed"; readonly error: Error };

const DETAIL_MAX = 60_000;
const over = ({ status }: Step) => status === "completed" || status === "failed" || status === "cancelled";

/** One conversation's harness: its process, its session and the turn under way. */
export class HarnessTurns {
	readonly harness: HarnessId;
	readonly #folder: string;
	readonly #launch: Launch;
	#process: AcpProcess | undefined;
	#session = "";
	#running = false;
	#loading = false;
	#events: TurnEvent[] = [];
	readonly #steps = new Map<string, Step>();
	readonly #wakes = new Set<() => void>();
	#ended: Promise<void> = Promise.resolve();

	constructor(harness: HarnessId, folder: string, launch: Launch) {
		this.harness = harness;
		this.#folder = folder;
		this.#launch = launch;
	}

	get running(): boolean {
		return this.#running;
	}

	/** Whether a turn has news to come, or some nobody read yet: it may end while Pi still shows its last step. */
	get unread(): boolean {
		return this.#running || this.#events.length > 0;
	}

	/** What it said and nobody read, taken out: the rest of a turn that something written meanwhile ended. */
	rest(): TurnEvent[] {
		return this.#events.splice(0);
	}

	/** The harness's session, opened again by its id when it had one; `fresh`: it remembers nothing. */
	async open(session: string): Promise<{ readonly session: string; readonly fresh: boolean }> {
		if (this.#process !== undefined && this.#session !== "") return { session: this.#session, fresh: false };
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
		const capabilities = asRecord((await initialize(process)).agentCapabilities);
		const where = { cwd: process.folder ?? this.#folder, mcpServers: [] };
		if (session !== "") {
			const resumes = Object.hasOwn(asRecord(capabilities.sessionCapabilities), "resume");
			try {
				this.#loading = true;
				await process.request(resumes ? "session/resume" : "session/load", { sessionId: session, ...where });
				this.#session = session;
				return { session, fresh: false };
			} catch {
				// It lost the session: a new one.
			} finally {
				this.#loading = false;
			}
		}
		this.#session = asText((await process.request("session/new", where)).sessionId);
		return { session: this.#session, fresh: true };
	}

	start(text: string): void {
		this.#events = [];
		this.#steps.clear();
		this.#running = true;
		this.#ended = this.#turn(text);
	}

	async #turn(text: string): Promise<void> {
		try {
			const process = this.#process;
			if (process === undefined) throw new Error(`${HARNESSES[this.harness].title} ended.`);
			const prompt = [{ type: "text", text }];
			const { stopReason } = await process.request("session/prompt", { sessionId: this.#session, prompt });
			this.#over({ kind: "done", reason: asText(stopReason) });
		} catch (error) {
			this.#over({ kind: "failed", error: error instanceof Error ? error : new Error(String(error)) });
		}
	}

	#over(event: TurnEvent): void {
		this.#running = false;
		for (const step of this.#steps.values()) {
			step.question?.settle(undefined);
			if (!over(step)) step.status = "cancelled";
		}
		this.#tell(event);
	}

	/** Asks the harness to end the turn under way, and waits until it did (its process is ended if it doesn't). */
	async cancel(): Promise<void> {
		if (!this.#running) return;
		for (const step of this.#steps.values()) step.question?.settle(undefined);
		this.#process?.notify("session/cancel", { sessionId: this.#session });
		const late = setTimeout(() => this.close(), 10_000);
		await this.#ended;
		clearTimeout(late);
	}

	close(): void {
		const process = this.#process;
		this.#process = undefined;
		process?.close();
	}

	step(id: string): Step | undefined {
		return this.#steps.get(id);
	}

	/** Until `ready` holds, looked at again at each news of the harness. */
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
		await this.until(() => this.#events.length > 0, signal);
		return this.#events.shift()!;
	}

	/** The steps told right after one another: the harness runs them at once. */
	together(): Step[] {
		const steps: Step[] = [];
		while (this.#events[0]?.kind === "step") steps.push((this.#events.shift() as { step: Step }).step);
		return steps;
	}

	#tell(event?: TurnEvent): void {
		if (event !== undefined) this.#events.push(event);
		for (const wake of [...this.#wakes]) wake();
	}

	#update(update: Json): void {
		if (this.#loading || !this.#running) return;
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				if (text !== "") this.#tell({ kind: "text", text });
				break;
			case "agent_thought_chunk":
				if (text !== "") this.#tell({ kind: "thought", text });
				break;
			case "tool_call":
			case "tool_call_update":
				this.#stepped(update);
				break;
		}
	}

	#stepped(update: Json): Step {
		const id = asText(update.toolCallId);
		const known = this.#steps.get(id);
		const step: Step = known ?? {
			id,
			title: "",
			kind: "other",
			status: "pending",
			input: undefined,
			output: "",
			question: undefined,
		};
		step.title = asText(update.title) || step.title;
		step.kind = asText(update.kind) || step.kind;
		step.status = asText(update.status) || step.status;
		step.input = update.rawInput ?? step.input;
		const output = asList(update.content)
			.map((one) => (one.type === "diff" ? asText(one.path) : asText(asRecord(one.content).text)))
			.filter((line) => line !== "")
			.join("\n");
		step.output = output || step.output;
		if (known === undefined) {
			this.#steps.set(id, step);
			this.#tell({ kind: "step", step });
		} else this.#tell();
		return step;
	}

	#ask(request: Json): Promise<string | undefined> {
		if (!this.#running) return Promise.resolve(undefined);
		const step = this.#stepped(asRecord(request.toolCall));
		const detail = step.input === undefined ? step.output : JSON.stringify(step.input, null, 2);
		const whole = detail.length <= DETAIL_MAX;
		const options = asList(request.options)
			.map(({ optionId, name, kind }) => ({
				id: asText(optionId),
				name: asText(name),
				allows: !asText(kind).startsWith("reject"),
			}))
			// What a person can't read whole, they can't allow.
			.filter(({ allows }) => whole || !allows);
		return new Promise((resolve) => {
			step.question = {
				title: step.title.slice(0, 1_000),
				detail: whole ? detail : "Too long to show whole, so it can't be allowed here.",
				options,
				settle: (option) => {
					step.question = undefined;
					resolve(option);
				},
			};
			this.#tell();
		});
	}
}

export { over };
