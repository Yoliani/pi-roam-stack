// The harnesses on a session's worker: what answers a request of the provider in `contract.ts`.
//
// Pi asks its "model" for an answer and the harness runs its whole loop. Its text streams as the answer. Where it starts a
// step, the piece ends with a call of the step tool (`step.ts`), and Pi's next request goes on with the same turn
// (`turn.ts`). So the session, its subagents, their reports, Stop and restarts are Pi's own. A turn that a restart or a
// reload cut goes on in the harness's own session, which is told so.

import {
	BACKGROUND_CONTEXT,
	contribute,
	type defineFacet,
	type FacetHost,
	type PiRoamPrincipal,
	type RegistryValue,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CompactionTask,
	type ConversationId,
	createProvider,
	defineDoc,
	defineExtension,
	GenerationTask,
	getCurrentTools,
	hook,
	type Message,
	type SimpleStreamOptions,
	type TranscriptContext,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineProcesses, type MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import {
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
import { Answer } from "./answer.ts";
import {
	ENGINE_API,
	ENGINE_TYPE,
	type EngineSettings,
	FIRST_SETTINGS,
	HarnessProvider,
	isHarness,
	PROVIDER_NAME,
	SETTINGS_ENV,
	STEP_TOOL,
} from "./contract.ts";
import { CUT, endsInMessage, FOR_AN_AGENT, toldOf } from "./prompt.ts";
import { Slots } from "./slots.ts";
import { stepTool } from "./step.ts";
import { HarnessTurns } from "./turn.ts";

/**
 * A conversation's harness sessions, by harness: `told`, the time of the newest message it was given (0: none);
 * `isOpen`, whether a turn is under way. A fork starts with none.
 */
const SessionsDoc = defineDoc<{
	sessions: { [harness: string]: { session: string; told: number; isOpen: boolean } };
}>({
	kind: harnessesPlugin.id("sessions"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ sessions: {} }),
	checkpointWhen: () => true,
});
const NEW_SESSION = { session: "", told: 0, isOpen: false };

type Model = { readonly id: string; readonly api: string; readonly provider: string };

export function serveEngineWorker(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	thingHarness(facet, HarnessProvider, () => ({}));
	contribute(host, harnessesPlugin.id("engine"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const engine = new Engine(self.registry(SessionHarness), self.registry(MachineProcesses), runtime);
		self.open(
			async () => null,
			() => engine.end(),
		);
		self.contribute(ModelProviderCode, [{ kind: HarnessProvider.name, load: async () => engine.provider() }]);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: harnessesPlugin.id("engine"),
				tools: [stepTool(runtime, (conversation) => engine.turnOf(conversation))],
				hooks: [
					hook(GenerationTask, {
						// No other model is told of the step tool.
						beforeRequest: async ({ messages }, api, context) => {
							const ref = (await api.agent(context)).model;
							if (ref !== undefined && api.models.getModel(ref.provider, ref.modelId)?.api === ENGINE_API)
								return undefined;
							return { messages: messages.map(withoutStep) };
						},
						// The provider asks which conversation it answers.
						beforeProviderRequest: ({ model }, api) =>
							model.api === ENGINE_API ? { payload: { conversation: api.conversationId } } : undefined,
						// A Stop between two pieces reaches the harness too.
						onRunEnd: (_end, api) => void engine.turnOf(api.conversationId)?.cancel(),
					}),
					hook(CompactionTask, {
						// The harness makes room in its context itself: a summary would cost a turn and change nothing.
						beforeCompact: async (_compaction, api, context) => {
							const ref = (await api.agent(context)).model;
							const isOurs =
								ref !== undefined && api.models.getModel(ref.provider, ref.modelId)?.api === ENGINE_API;
							return isOurs ? { kind: "decline" } : undefined;
						},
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

/** The settings a request carries; the first ones, which ask, when it carries none. */
function settingsIn(options: SimpleStreamOptions | undefined): EngineSettings {
	const text = options?.env?.[SETTINGS_ENV];
	return text === undefined ? FIRST_SETTINGS : (JSON.parse(text) as EngineSettings);
}

/** The session's harnesses: each conversation's, and the places they work in. */
class Engine {
	readonly #harness: RegistryValue<OpenHarness | undefined>;
	readonly #starter: RegistryValue<MachineProcessStarter>;
	readonly #runtime: RegistryValue<WorkerRuntime>;
	readonly #turns = new Map<ConversationId, HarnessTurns>();
	readonly #slots = new Slots();
	/** This code goes (a reload, the worker's end) while what it does goes on. */
	#isEnding = false;

	constructor(
		harness: RegistryValue<OpenHarness | undefined>,
		starter: RegistryValue<MachineProcessStarter>,
		runtime: RegistryValue<WorkerRuntime>,
	) {
		this.#harness = harness;
		this.#starter = starter;
		this.#runtime = runtime;
	}

	turnOf(conversation: ConversationId): HarnessTurns | undefined {
		return this.#turns.get(conversation);
	}

	end(): void {
		this.#isEnding = true;
		for (const turn of this.#turns.values()) turn.close();
	}

	provider() {
		const stream = (model: Model, context: TranscriptContext, options?: SimpleStreamOptions) => {
			const out = new Answer(model);
			this.#answer(model.id, context.messages, options, out).catch((error: unknown) => {
				const why = isHarness(model.id) ? explained(model.id, error) : String(error);
				// Worded so that Pi asks again: the code that takes over goes on with the turn.
				if (this.#isEnding) out.failed(false, "Connection closed: the harness was ended by a reload.", true);
				else out.failed(options?.signal?.aborted === true, why);
			});
			return out.stream;
		};
		return createProvider({
			id: ENGINE_TYPE,
			name: PROVIDER_NAME,
			baseUrl: "process://harness",
			auth: {
				apiKey: { name: PROVIDER_NAME, resolve: async () => ({ auth: { apiKey: "external-process" } }) },
			},
			// The server lists them.
			models: [],
			api: { stream, streamSimple: stream },
		});
	}

	async #answer(
		harness: string,
		messages: readonly Message[],
		options: SimpleStreamOptions | undefined,
		out: Answer,
	): Promise<void> {
		const signal = options?.signal;
		out.start();
		if (!isHarness(harness)) throw new Error(`There is no harness ${harness}.`);
		const { title } = HARNESSES[harness];
		// Our hook says whose request it is; one beside a conversation (a summary, a council) has none.
		const asked = (await options?.onPayload?.({}, { id: harness } as never)) as
			| { readonly conversation?: ConversationId }
			| undefined;
		const conversation = asked?.conversation;
		if (conversation === undefined)
			throw new Error(`${title} is an agent of its own: it works in a session, not for a single answer beside one.`);
		if (!getCurrentTools(messages).some(({ name }) => name === STEP_TOOL))
			throw new Error(
				`${title} works with its own tools, so it can't be held to a list of Pi's. Start it without \`tools\`.`,
			);
		const settings = settingsIn(options);
		const asks = !settings.unasked.includes(harness);
		let turn = this.#turns.get(conversation);
		if (turn !== undefined && (turn.harness !== harness || (turn.asks !== asks && !turn.unread))) {
			await turn.cancel();
			turn.close();
			this.#turns.delete(conversation);
			turn = undefined;
		}
		const { durable } = this.#harness.value!;
		const { stored, isSubagent, isFork } = await durable.commit(async (tx) => {
			const record = await tx.conversation(conversation);
			const { sessions } = await tx.doc(SessionsDoc, conversation);
			return {
				stored: { ...NEW_SESSION, ...sessions[harness] },
				isSubagent: record?.owner !== undefined,
				isFork: record?.parent !== undefined,
			};
		}, BACKGROUND_CONTEXT);
		if (isSubagent && isFork)
			throw new Error(
				`${title} gets only a task, never your conversation: start it without \`context: "fork"\`, and write what it needs to know in the task.`,
			);
		const keep = (change: Partial<typeof NEW_SESSION>) =>
			durable.commit(async (tx) => {
				const { sessions } = await tx.doc(SessionsDoc, conversation);
				sessions[harness] = { ...(sessions[harness] ?? NEW_SESSION), ...change };
			}, BACKGROUND_CONTEXT);
		const news = messages.some(({ role, timestamp }) => role === "user" && timestamp > stored.told);
		// Stopped while it starts: nothing to ask it, its process goes.
		const abort = () => void (turn?.running === true ? turn.cancel() : turn?.close());
		signal?.addEventListener("abort", abort, { once: true });
		try {
			signal?.throwIfAborted();
			if (turn?.unread !== true || news) {
				if (stored.told === 0) this.#checkStart(harness, asks, messages, isSubagent);
				// Nothing can be added to a turn under way: what was written meanwhile ends it at this step, and goes on in
				// the next one of the same session.
				const isSteered = turn?.unread === true;
				if (turn !== undefined && isSteered) {
					await turn.cancel();
					for (const event of turn.rest())
						if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
				}
				if (this.#slots.isFull(conversation, settings.atOnce))
					out.said(
						"thought",
						`${title} waits: ${settings.atOnce} ${settings.atOnce === 1 ? "harness is" : "harnesses are"} at work in this session already, as many as its settings allow.\n\n`,
					);
				await this.#slots.take(conversation, settings.atOnce, signal);
				try {
					if (turn === undefined) {
						turn = await this.#start(harness, asks, conversation, signal);
						this.#turns.set(conversation, turn);
					}
					const opened = await turn.open(stored.session);
					signal?.throwIfAborted();
					const told = toldOf(messages, opened.fresh ? 0 : stored.told, harness);
					const isCut = stored.isOpen && !isSteered;
					const newest = Math.max(stored.told, ...messages.map(({ timestamp }) => timestamp));
					await keep({ session: opened.session, told: newest, isOpen: true });
					const prompt = [
						told.isForAgent && opened.fresh ? FOR_AN_AGENT : "",
						told.before,
						isCut ? CUT : "",
						// A first word such as "/mode" would be a command of the harness: only a person gives those.
						told.isForAgent && /^\s*[/!#]/.test(told.now) ? `The message:\n${told.now}` : told.now,
					];
					const text = prompt.filter((part) => part !== "").join("\n\n") || "Go on from where you stopped.";
					turn.start(text, () => this.#slots.give(conversation));
				} catch (error) {
					this.#slots.give(conversation);
					throw error;
				}
			}
			const under = turn!;
			for (;;) {
				const event = await under.next(signal);
				if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
				else if (event.kind === "step") return out.steps([event.step, ...under.together()], harness);
				else if (event.kind === "failed") throw event.error;
				else {
					await keep({ isOpen: false });
					if (event.reason !== "end_turn") out.note(endOf(title, event.reason, under));
					return out.done(event.reason === "max_tokens" ? "length" : "stop");
				}
			}
		} catch (error) {
			// Stopped or failed is over for good: the next message starts a turn of its own.
			if (!this.#isEnding) await keep({ isOpen: false });
			throw error;
		} finally {
			signal?.removeEventListener("abort", abort);
		}
	}

	/**
	 * Refuses a harness that would take over in the middle of an answer or be told what a subagent did before it, and one
	 * an agent starts though it doesn't ask before everything it does.
	 */
	#checkStart(harness: HarnessId, asks: boolean, messages: readonly Message[], isSubagent: boolean): void {
		const { title, unasked } = HARNESSES[harness];
		if (asks && unasked !== undefined && (isSubagent || toldOf(messages, 0, harness).isForAgent))
			throw new Error(
				`${title} changes files without asking, so an agent can't start it. A person can choose it as a session's model. An Admin can let agents start it: in Global's settings, Agent harnesses, By its own settings.`,
			);
		if (!endsInMessage(messages))
			throw new Error(
				`${title} can't take over in the middle of an answer. Send a message, and it goes on from there.`,
			);
		if (isSubagent && messages.some(({ role }) => role === "assistant"))
			throw new Error(`${title} gets only a task. Start a new subagent on it instead of changing this one's model.`);
	}

	/** A harness for `conversation`, in the folder and on the machine it works on, while the agents may work there. */
	async #start(
		harness: HarnessId,
		asks: boolean,
		conversation: ConversationId,
		signal: AbortSignal | undefined,
	): Promise<HarnessTurns> {
		const { title, asking } = HARNESSES[harness];
		const open = this.#harness.value!;
		const own = withChordHost(this.#runtime.value.host, BACKGROUND_CONTEXT);
		const context = signal === undefined ? own : withAbortSignal(signal, own);
		const location = await open.location(conversationKey(conversation), context);
		if (location === undefined) throw new Error(`${title} needs a folder: choose where this session works.`);
		const env = await open.env(location, context);
		if (env === undefined)
			throw new Error(
				`${title} wasn't started: the agents of this session may not work on that machine, or it can't be reached now.`,
			);
		const launch: Launch = async (argv, _cwd, { stdout, stderr }) => {
			const program = await this.#starter.value.start(
				env,
				{
					argv: withLoginPath(argv),
					onStdout: stdout,
					onStderr: stderr,
					...(asks && asking.env !== undefined ? { env: asking.env } : {}),
				},
				own,
			);
			return {
				write: (data) => program.write(data),
				closeStdin: () => program.closeStdin(),
				close: () => program.close(),
				exited: program.exited.then((code) => `exit ${code}`),
			};
		};
		return new HarnessTurns(harness, asks, env.cwd, launch);
	}
}

/** Why a turn ended before the harness was done, as the last words of its answer. */
function endOf(title: string, reason: string, turn: HarnessTurns): string {
	const { refused } = turn;
	if (reason === "cancelled" && refused.length > 0)
		return `A person said no to: ${refused.join(", ")}. ${title} ended its turn there.`;
	if (reason === "refusal") return `${title} refused to go on with this.`;
	if (reason === "max_tokens") return `${title} stopped at the longest answer its model gives.`;
	if (reason === "max_turn_requests") return `${title} stopped at the most steps it takes in one turn.`;
	return `${title} ended its turn early.`;
}
