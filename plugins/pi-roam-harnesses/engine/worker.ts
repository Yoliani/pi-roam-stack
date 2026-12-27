// SPIKE. The harnesses on a session's worker: request code for the provider of `contract.ts`, the step tool, and hooks.
//
// Pi asks the "model" for an answer; the harness runs its whole loop. Its text streams as the answer. Where it starts a
// tool call, the piece ends with a call of the step tool, whose execution waits for the harness's call and gives its
// output, so Pi shows, stops and counts it as any other. What it asks before a call is a request to people, raised
// from that step. Pi's next request goes on with the same turn. A turn a restart cut is told to go on where it stopped.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	type defineFacet,
	type FacetHost,
	obj,
	type PiRoamPrincipal,
	type RegistryValue,
	type RequestId,
	SessionRequestWrites,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type AssistantMessage,
	CompactionTask,
	type ConversationId,
	chord,
	createAssistantMessageEventStream,
	createProvider,
	defineDoc,
	defineExtension,
	GenerationTask,
	getCurrentTools,
	hook,
	type Message,
	RequestSettled,
	raiseAsAgents,
	type SimpleStreamOptions,
	type TranscriptContext,
	uuidv7,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineProcesses, type MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import {
	defineTool,
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { explained } from "../acp/acp.ts";
import { type Launch, withLoginPath } from "../acp/launch.ts";
import { HARNESSES, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { ENGINE_API, ENGINE_TYPE, HarnessEngines, HarnessQuestion, isHarness, STEP_TOOL } from "./contract.ts";
import { HarnessTurns, over, type Step } from "./turn.ts";

type Session = {
	readonly harness: RegistryValue<OpenHarness | undefined>;
	readonly starter: RegistryValue<MachineProcessStarter>;
	readonly runtime: RegistryValue<WorkerRuntime>;
};

/** The conversations' harnesses on this worker; `ending`: this code goes (an apply, the worker's end), its work goes on. */
type Turns = Map<ConversationId, HarnessTurns> & { ending?: boolean };

/**
 * Each conversation's harness sessions, by harness: `told`, the time of the newest message it was given; `open`, a turn
 * under way. A fork starts with none and is told what was said.
 */
const EngineDoc = defineDoc<{ sessions: { [harness: string]: { session: string; told: number; open: boolean } } }>({
	kind: harnessesPlugin.id("engine-sessions"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ sessions: {} }),
	checkpointWhen: () => true,
});

const CUT =
	"Pi restarted while you worked on this, and your turn was cut off. Go on from where you stopped: look at what is " +
	"already done before you do anything again, then finish and answer.";

/** How often a call waiting for a person looks whether its harness still runs (a restart ended it). */
const LOOK_MS = 60_000;

export function serveEngineWorker(
	host: FacetHost<PiRoamPrincipal>,
	_facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	contribute(host, harnessesPlugin.id("engine"), (self) => {
		const session: Session = {
			harness: self.registry(SessionHarness),
			starter: self.registry(MachineProcesses),
			runtime: self.registry(WorkerRuntime),
		};
		const turns: Turns = new Map<ConversationId, HarnessTurns>();
		self.open(
			async () => null,
			() => {
				turns.ending = true;
				for (const one of turns.values()) one.close();
			},
		);
		self.contribute(ModelProviderCode, [
			{ kind: HarnessEngines.name, load: async () => engineProvider(session, turns) },
		]);
		/** The provider's id here, as a conversation's model names it. */
		let engines: string | undefined;
		thingHarness(self, HarnessEngines, (things) => {
			engines = things.at(-1)?.thing;
			return {};
		});
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: harnessesPlugin.id("engine"),
				tools: [stepTool(session, turns)],
				hooks: [
					hook(GenerationTask, {
						// No other model is told of the step tool.
						beforeRequest: async ({ messages }, api, context) => {
							if ((await api.agent(context)).model?.provider === engines) return undefined;
							return { messages: messages.map(withoutStep) };
						},
						// The provider asks which conversation it answers for.
						beforeProviderRequest: ({ model }, api) =>
							model.api === ENGINE_API ? { payload: { conversation: api.conversationId } } : undefined,
						// A Stop between two pieces reaches the harness too.
						onRunEnd: (_end, api) => void turns.get(api.conversationId)?.cancel(),
					}),
					hook(CompactionTask, {
						// The harness keeps its context itself: a summary by it would cost a turn and change nothing.
						beforeCompact: async (_compaction, api, context) =>
							(await api.agent(context)).model?.provider === engines ? { kind: "decline" } : undefined,
					}),
				],
			}),
		]);
	});
}

function withoutStep(message: Message): Message {
	if (message.role !== "system" || message.toolsAdded?.some(({ name }) => name === STEP_TOOL) !== true) return message;
	return { ...message, toolsAdded: message.toolsAdded.filter(({ name }) => name !== STEP_TOOL) };
}

/** Starts the harness's program where the conversation works, while that machine lets the agents work there. */
async function placeOf(
	{ harness, starter, runtime }: Session,
	conversation: ConversationId,
	signal: AbortSignal | undefined,
): Promise<{ readonly folder: string; readonly launch: Launch }> {
	const open = harness.value;
	if (open === undefined) throw new Error("This session is still starting: ask again.");
	const own = withChordHost(runtime.value.host, BACKGROUND_CONTEXT);
	const context = signal === undefined ? own : withAbortSignal(signal, own);
	const location = await open.location(conversationKey(conversation), context);
	if (location === undefined) throw new Error("A harness needs a folder: choose where this session works.");
	const env = await open.env(location, context);
	if (env === undefined) throw new Error("This session's agents may not work on that machine now.");
	const launch: Launch = async (argv, _cwd, { stdout, stderr }) => {
		const program = await starter.value.start(
			env,
			{ argv: withLoginPath(argv), onStdout: stdout, onStderr: stderr },
			own,
		);
		return {
			write: (data) => program.write(data),
			closeStdin: () => program.closeStdin(),
			close: () => program.close(),
			exited: program.exited.then((code) => `exit ${code}`),
		};
	};
	return { folder: location.folder, launch };
}

function engineProvider(session: Session, turns: Turns) {
	const stream = (
		model: { readonly id: string; readonly api: string; readonly provider: string },
		context: TranscriptContext,
		options?: SimpleStreamOptions,
	) => {
		const out = new Answer(model);
		answer(session, turns, model, context, options, out).catch((error: unknown) =>
			out.failed(
				options?.signal?.aborted === true,
				isHarness(model.id) ? explained(model.id, error) : String(error),
			),
		);
		return out.stream;
	};
	return createProvider({
		id: ENGINE_TYPE,
		name: "Agent harnesses",
		baseUrl: "process://harness",
		auth: { apiKey: { name: "Agent harnesses", resolve: async () => ({ auth: { apiKey: "external-process" } }) } },
		models: [],
		api: { stream, streamSimple: stream },
	});
}

async function answer(
	session: Session,
	turns: Turns,
	model: { readonly id: string },
	{ messages }: TranscriptContext,
	options: SimpleStreamOptions | undefined,
	out: Answer,
): Promise<void> {
	const signal = options?.signal;
	out.start();
	const harness = model.id;
	if (!isHarness(harness)) throw new Error(`There is no harness ${harness}.`);
	// `beforeProviderRequest` says whose request it is; none does for a request beside a conversation.
	const asked = (await options?.onPayload?.({}, model as never)) as { conversation?: ConversationId } | undefined;
	const conversation = asked?.conversation;
	if (conversation === undefined) throw new Error(`${HARNESSES[harness].title} answers only in a conversation.`);
	if (!getCurrentTools(messages).some(({ name }) => name === STEP_TOOL))
		throw new Error(
			`${HARNESSES[harness].title} works with its own tools, so it can't run with a list of tools: leave \`tools\` out.`,
		);
	let turn = turns.get(conversation);
	if (turn !== undefined && turn.harness !== harness) {
		await turn.cancel();
		turn.close();
		turn = undefined;
	}
	const { durable } = session.harness.value!;
	const stored = await durable.commit(
		async (tx) => ({ ...(await tx.doc(EngineDoc, conversation)).sessions[harness] }),
		BACKGROUND_CONTEXT,
	);
	const keep = (change: { session?: string; told?: number; open?: boolean }) =>
		durable.commit(async (tx) => {
			const { sessions } = await tx.doc(EngineDoc, conversation);
			sessions[harness] = { ...(sessions[harness] ?? { session: "", told: 0, open: false }), ...change };
		}, BACKGROUND_CONTEXT);
	// Failed and stopped answers are not in `messages`: what a harness knows goes by the time of what it was given.
	const told = stored.told ?? 0;
	const news = messages.some(({ role, timestamp }) => role === "user" && timestamp > told);
	const abort = () => void turn?.cancel();
	signal?.addEventListener("abort", abort, { once: true });
	try {
		signal?.throwIfAborted();
		if (turn?.unread !== true || news) {
			if (turn === undefined) {
				const { folder, launch } = await placeOf(session, conversation, signal);
				turn = new HarnessTurns(harness, folder, launch);
				turns.set(conversation, turn);
			}
			// ACP has no way to add to a turn under way: what was written meanwhile ends it, and goes on in the next.
			const steered = turn.unread;
			if (steered) {
				await turn.cancel();
				for (const event of turn.rest())
					if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
			}
			const opened = await turn.open(stored.session ?? "");
			signal?.throwIfAborted();
			const cut = stored.open === true && !steered;
			const { earlier, now } = promptOf(messages, opened.fresh ? 0 : told);
			const newest = Math.max(told, ...messages.map(({ timestamp }) => timestamp));
			await keep({ session: opened.session, told: newest, open: true });
			turn.start([...earlier, ...(cut ? [CUT] : []), ...now].join("\n\n"));
		}
		for (;;) {
			const event = await turn.next(signal);
			if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
			else if (event.kind === "failed") throw event.error;
			else if (event.kind === "step") {
				return out.steps([event.step, ...turn.together()], harness);
			} else {
				await keep({ open: false });
				return out.done(event.reason === "max_tokens" ? "length" : "stop");
			}
		}
	} catch (error) {
		// Cut by a reload: worded so that Durable asks again, and the next code goes on with the turn.
		if (turns.ending === true) throw new Error("Connection closed: the harness was ended by a reload.");
		// Stopped or failed: over for good, so the next message starts a turn of its own.
		await keep({ open: false });
		throw error;
	} finally {
		signal?.removeEventListener("abort", abort);
	}
}

/** What a user message says, without Pi's block about who sent it. */
function saidIn({ content }: Extract<Message, { role: "user" }>): string {
	if (typeof content === "string") return content;
	return content
		.flatMap((part) => (part.type === "text" && !part.text.startsWith("<sender") ? [part.text] : []))
		.join("\n\n");
}

/** What a harness wasn't given yet (messages after `told`): what was said meanwhile, retold, and what to answer now. */
function promptOf(messages: readonly Message[], told: number): { earlier: string[]; now: string[] } {
	const since = messages.filter(
		(one) =>
			one.timestamp > told &&
			(one.role === "user" || (one.role === "assistant" && (told === 0 || one.api !== ENGINE_API))),
	);
	const last = since.findLastIndex(({ role }) => role !== "user");
	const now = since.slice(last + 1).flatMap((one) => (one.role === "user" ? [saidIn(one)] : []));
	const lines = since.slice(0, last + 1).flatMap((one) => {
		if (one.role === "user") return [`User: ${saidIn(one)}`];
		if (one.role !== "assistant") return [];
		const text = one.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		return text === "" ? [] : [`Assistant: ${text}`];
	});
	return { earlier: lines.length === 0 ? [] : [`What was said before:\n${lines.join("\n")}`], now };
}

/** One assistant message, streamed. */
class Answer {
	readonly id = `acp_${uuidv7()}`;
	readonly stream = createAssistantMessageEventStream();
	readonly #message: AssistantMessage;

	constructor(model: { readonly id: string; readonly api: string; readonly provider: string }) {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
		this.#message = {
			role: "assistant",
			content: [],
			api: model.api,
			provider: model.provider,
			model: model.id,
			responseId: this.id,
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost },
			stopReason: "pending",
			timestamp: Date.now(),
		};
	}

	start(): void {
		this.stream.push({ type: "start", partial: this.#message });
	}

	said(kind: "text" | "thought", delta: string): void {
		const partial = this.#message;
		const type = kind === "text" ? "text" : "thinking";
		if (partial.content.at(-1)?.type !== type) {
			this.#endBlock();
			partial.content.push(type === "text" ? { type, text: "" } : { type, thinking: "" });
			this.stream.push({ type: `${type}_start`, contentIndex: partial.content.length - 1, partial });
		}
		const block = partial.content.at(-1)!;
		if (block.type === "text") block.text += delta;
		else if (block.type === "thinking") block.thinking += delta;
		this.stream.push({ type: `${type}_delta`, contentIndex: partial.content.length - 1, delta, partial });
	}

	steps(steps: readonly Step[], harness: HarnessId): void {
		this.#endBlock();
		const partial = this.#message;
		for (const { id, title, kind } of steps) {
			const args = { call: id, harness, title, kind };
			const toolCall = { type: "toolCall" as const, id: `step_${uuidv7()}`, name: STEP_TOOL, arguments: args };
			const contentIndex = partial.content.push(toolCall) - 1;
			this.stream.push({ type: "toolcall_start", contentIndex, partial });
			this.stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(args), partial });
			this.stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
		}
		this.#end("toolUse");
	}

	done(reason: "stop" | "length"): void {
		this.#endBlock();
		this.#end(reason);
	}

	failed(aborted: boolean, why: string): void {
		const reason = aborted ? "aborted" : "error";
		this.#message.stopReason = reason;
		this.#message.errorMessage = why;
		this.stream.push({ type: "error", reason, error: this.#message });
		this.stream.end();
	}

	#end(reason: "stop" | "length" | "toolUse"): void {
		this.#message.stopReason = reason;
		this.stream.push({ type: "done", reason, message: this.#message });
		this.stream.end();
	}

	#endBlock(): void {
		const partial = this.#message;
		const contentIndex = partial.content.length - 1;
		const block = partial.content[contentIndex];
		if (block?.type === "text") this.stream.push({ type: "text_end", contentIndex, content: block.text, partial });
		else if (block?.type === "thinking")
			this.stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial });
	}
}

/** The harness's tool call, as Pi's: it waits for it, asks people what the harness asks, and gives its output. */
function stepTool(session: Session, turns: Turns) {
	return defineTool({
		name: STEP_TOOL,
		direct: true,
		description: "A step of the agent harness that answers here. Only the harness makes these calls.",
		parameters: obj({ call: str(), harness: str(), title: str(), kind: str() }),
		structuredOutputSchema: str(),
		execute: async ({ call }, api, context) => {
			const turn = turns.get(api.conversationId);
			const step = turn?.step(call);
			const asked = (api.checkpoint as { request: RequestId } | undefined)?.request;
			if (turn === undefined || step === undefined) {
				// A restart ended the harness while this waited for a person: nobody needs the answer any more.
				if (asked !== undefined) await withdraw(session, asked, context);
				return failed("Pi restarted while the harness was at this step. It goes on from here.");
			}
			const signal = context.abortSignal;
			const stop = () => void turn.cancel();
			signal?.addEventListener("abort", stop, { once: true });
			try {
				for (;;) {
					const question = step.question;
					if (question !== undefined) {
						const { title, detail, options } = question;
						const input = { harness: turn.harness, title, detail, options: [...options] };
						const why = `${HARNESSES[turn.harness].title} asks before it does this.`;
						const { request } = await raiseAsAgents(HarnessQuestion, { input, why }, context);
						const settled = await api.readSignal(RequestSettled, request, context);
						if (settled?.kind !== "value")
							return {
								kind: "sleep" as const,
								checkpoint: { request },
								signals: [RequestSettled.key(request)],
								until: api.now() + LOOK_MS,
							};
						const { status, result } = settled.value;
						const option =
							status === "resolved" ? (result as { option?: string } | undefined)?.option : undefined;
						question.settle(options.some(({ id }) => id === option) ? option : undefined);
						continue;
					}
					if (over(step)) break;
					await turn.until(() => step.question !== undefined || over(step), signal);
				}
			} finally {
				signal?.removeEventListener("abort", stop);
			}
			if (step.status !== "completed") return failed(step.output || `${step.title}: ${step.status}`);
			return { output: [{ type: "text" as const, text: step.output }], structuredOutput: step.output };
		},
		// Stopped while a person was asked.
		cancel: async (_args, api, context) => {
			await turns.get(api.conversationId)?.cancel();
			const asked = (api.checkpoint as { request: RequestId } | undefined)?.request;
			if (asked !== undefined) await withdraw(session, asked, context);
		},
	});
}

const failed = (text: string) => ({ output: [{ type: "text" as const, text }], structuredOutput: text, isError: true });

async function withdraw({ runtime }: Session, request: RequestId, context: Context): Promise<void> {
	const { session } = runtime.value;
	await chord(
		async (ctx) => (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx),
		context,
	).catch(() => {});
}
