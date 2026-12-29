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
	isChordError,
	type PiRoamPrincipal,
	type RegistryValue,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	CODEMODE_TOOL_NAME,
	CompactionTask,
	type ConversationId,
	chord,
	createProvider,
	defineDoc,
	defineExtension,
	GenerationTask,
	getCurrentTools,
	hook,
	InboxDoc,
	LiveDoc,
	type Message,
	type SimpleStreamOptions,
	type TranscriptContext,
	WorkerBusy,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { MachineProcesses, type MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { explained, type Json } from "../acp/acp.ts";
import { type Launch, withLoginPath } from "../acp/launch.ts";
import { HARNESS_IDS, HARNESSES, type HarnessId, offeredLevel } from "../harnesses.ts";
import { type Level, rankOf } from "../levels.ts";
import { harnessesPlugin } from "../plugin.ts";
import { Answer } from "./answer.ts";
import { aboutChildren, type Child, type Leader, lead, pisModel, startedIn } from "./children.ts";
import {
	type CarriedSettings,
	ENGINE_API,
	ENGINE_TYPE,
	FIRST_SETTINGS,
	HarnessProvider,
	harnessIn,
	ownModelIn,
	PROVIDER_NAME,
	SETTINGS_ENV,
	STEP_TOOL,
	speedIn,
} from "./contract.ts";
import { type LeadCall, refused as notDone } from "./lead.ts";
import { type Choice, HarnessModels, type Known, learned, type Now, UNKNOWN } from "./now.ts";
import { NowDoc, serveNow } from "./now-doc.ts";
import { keepOwn, loadOwn, serveOwn } from "./own-doc.ts";
import { LevelNow, TurnPermission } from "./permissions.ts";
import { CUT, endsInMessage, FOR_AN_AGENT, isByPerson, personOf, saidIn, type Told, toldOf } from "./prompt.ts";
import { Slots } from "./slots.ts";
import { stepTool } from "./step.ts";
import { HarnessTurns, refusedBy } from "./turn.ts";
import { isOurs, type Shell, worktreeAt } from "./worktree.ts";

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
/**
 * The conversations of the subagents that harnesses started from a chat: of Pi's own agents, a harness leads those alone.
 */
const LedDoc = defineDoc<{ started: string[] }>({
	kind: harnessesPlugin.id("led"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ started: [] }),
	checkpointWhen: () => true,
});
const NEW_SESSION = { session: "", told: 0, isOpen: false };

/** The tool Pi gives a subagent that is to answer in a `schema`. */
const REPLY_TOOL = "reply";

/** How often what a harness tells of itself is kept, at most. */
const KEEP_MS = 300;
/** How long the end of an answer waits for that at most. */
const TELL_MS = 2_000;
/** How long a command for a folder or a worktree may take. */
const SHELL_MS = 60_000;
/** The most of what it prints that is kept. */
const SHELL_MAX = 100_000;

type Env = NonNullable<Awaited<ReturnType<OpenHarness["env"]>>>;
type Model = {
	readonly id: string;
	readonly api: string;
	readonly provider: string;
	/** As `contract.ts` gave it: `off` is there where the harness has that for "none". */
	readonly thinkingLevelMap?: { readonly off?: string | null };
};
/** What a request's model is, for the harness: one of its own (`""`: the one it has by itself), and its speed. */
type Picked = {
	/** As Pi's lists have it. */
	readonly id: string;
	readonly model: string;
	readonly speed: string;
	readonly hasNone: boolean;
};

export function serveEngineWorker(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	thingHarness(facet, HarnessProvider, () => ({}));
	serveNow(host);
	let engineNow: Engine | undefined;
	serveOwn(host, (conversation, agent) => engineNow?.turnOf(conversation)?.stopOwn(agent) === true);
	contribute(host, harnessesPlugin.id("engine"), (self) => {
		// Pi stops a session's worker that nobody looks at and that has nothing to do: a harness whose own subagents work
		// on after its turn has.
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		const runtime = self.registry(WorkerRuntime);
		const engine = new Engine(
			self.registry(SessionHarness),
			self.registry(MachineProcesses),
			runtime,
			self.registry(SessionSettings),
			(count) => {
				try {
					busy.set(count);
				} catch (error) {
					// Its end comes a moment before `end` says so: nobody counts any more.
					if (!isChordError(error) || error.code !== "released") throw error;
				}
			},
		);
		engineNow = engine;
		self.open(
			async () => null,
			() => engine.end(),
		);
		self.contribute(ModelProviderCode, [{ kind: HarnessProvider.name, load: async () => engine.provider() }]);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: harnessesPlugin.id("engine"),
				tools: [
					stepTool(
						runtime,
						(conversation) => engine.turnOf(conversation),
						(conversation, request, title) => engine.tellWaits(conversation, request, title),
					),
				],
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
function settingsIn(options: SimpleStreamOptions | undefined): CarriedSettings {
	const text = options?.env?.[SETTINGS_ENV];
	return text === undefined ? { ...FIRST_SETTINGS, device: "" } : (JSON.parse(text) as CarriedSettings);
}

/** The session's harnesses: each conversation's, and the places they work in. */
class Engine {
	readonly #harness: RegistryValue<OpenHarness | undefined>;
	readonly #starter: RegistryValue<MachineProcessStarter>;
	readonly #runtime: RegistryValue<WorkerRuntime>;
	readonly #turns = new Map<ConversationId, HarnessTurns>();
	readonly #slots = new Slots();
	/** What to take back when a call of code mode for a harness that leads fails, by the call's id. */
	readonly #undo = new Map<string, () => Promise<void>>();
	/** The results of such calls whose subagent is noted already. */
	readonly #noted = new Set<string>();
	readonly #settings: RegistryValue<SessionSettings | undefined | null>;
	/** The turn of each conversation in which its parent was told that it waits. */
	readonly #toldWaits = new Map<ConversationId, number>();
	/** What was told to the server of each harness's models already. */
	readonly #learned = new Map<HarnessId, Known>();
	/** This code goes (a reload, the worker's end) while what it does goes on. */
	#isEnding = false;
	/** The harnesses whose own subagents work on after a turn, and who hears how many they are. */
	readonly #worksOn = new Set<HarnessTurns>();
	readonly #busy: (count: number) => void;

	constructor(
		harness: RegistryValue<OpenHarness | undefined>,
		starter: RegistryValue<MachineProcessStarter>,
		runtime: RegistryValue<WorkerRuntime>,
		settings: RegistryValue<SessionSettings | undefined | null>,
		busy: (count: number) => void,
	) {
		this.#busy = busy;
		this.#settings = settings;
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
			const harness = harnessIn(model.id);
			const picked = {
				id: model.id,
				model: ownModelIn(model.id),
				speed: speedIn(model.id),
				hasNone: model.thinkingLevelMap?.off === "off",
			};
			this.#answer(harness, picked, context.messages, options, out).catch((error: unknown) => {
				const why = harness !== undefined ? explained(harness, error) : String(error);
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
		harness: HarnessId | undefined,
		picked: Picked,
		messages: readonly Message[],
		options: SimpleStreamOptions | undefined,
		out: Answer,
	): Promise<void> {
		const signal = options?.signal;
		out.start();
		if (harness === undefined) throw new Error("There is no such harness.");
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
		const limit = settings.atOnce === 0 ? Number.POSITIVE_INFINITY : settings.atOnce;
		let turn = this.#turns.get(conversation);
		const leave = () => {
			turn?.close();
			this.#turns.delete(conversation);
			turn = undefined;
		};
		if (turn !== undefined && turn.harness !== harness) {
			await turn.cancel();
			leave();
		}
		// What came of what it asked Pi for in the turn under way.
		for (const one of messages) if (one.role === "toolResult") await this.#led(turn, conversation, one);
		const { durable } = this.#harness.value!;
		const { stored, isSubagent, isFork, branchOf } = await durable.commit(async (tx) => {
			const record = await tx.conversation(conversation);
			const { sessions } = await tx.doc(SessionsDoc, conversation);
			return {
				stored: { ...NEW_SESSION, ...sessions[harness] },
				isSubagent: record?.owner !== undefined,
				isFork: record?.parent !== undefined,
				branchOf: record?.parent === undefined ? null : conversationKey(record.parent.conversationId),
			};
		}, BACKGROUND_CONTEXT);
		if (isSubagent && isFork)
			throw new Error(
				`${title} gets only a task, never your conversation: start it without \`context: "fork"\`, and write what it needs to know in the task.`,
			);
		if (isSubagent && getCurrentTools(messages).some(({ name }) => name === REPLY_TOOL))
			throw new Error(
				`${title} works with its own tools, so it can't answer in a \`schema\`. Start it without one, and say in the task how to answer.`,
			);
		// Only the chat itself leads, one level deep, where Pi's agents may start subagents at all.
		const leads =
			settings.leads &&
			!isSubagent &&
			this.#mainOf() === conversationKey(conversation) &&
			getCurrentTools(messages).some(({ name }) => name === CODEMODE_TOOL_NAME);
		const keep = (change: Partial<typeof NEW_SESSION>) =>
			durable.commit(async (tx) => {
				const { sessions } = await tx.doc(SessionsDoc, conversation);
				sessions[harness] = { ...(sessions[harness] ?? NEW_SESSION), ...change };
			}, BACKGROUND_CONTEXT);
		const newest = Math.max(stored.told, ...messages.map(({ timestamp }) => timestamp));
		// What waits for the end of the turn under way isn't told yet, nor is it new.
		const known = Math.max(stored.told, turn?.held ?? 0);
		const news = isNewIn(messages, known);
		// Read before every turn, and before a message reaches the one under way: nothing starts without knowing it.
		const chosen =
			turn?.unread === true && !news
				? turn.level
				: await this.#levelOf(
						harness,
						conversation,
						messages,
						{ hasWorked: stored.told > 0, isSubagent, branchOf },
						signal,
					);
		const level = offeredLevel(harness, chosen);
		if (turn !== undefined && (turn.level !== level || turn.leads !== leads) && !turn.unread) leave();
		// Stopped while it starts: nothing to ask it, its process goes.
		const abort = () => void (turn?.running === true ? turn.cancel() : turn?.close());
		let watch: { isCalled(): boolean; stop(): void } | undefined;
		signal?.addEventListener("abort", abort, { once: true });
		try {
			signal?.throwIfAborted();
			// In the middle of a turn what it can't be given leaves out that one message; the work goes on.
			const [live, refused] = [
				turn?.running === true || turn?.lingers === true ? turn : undefined,
				refusedBy(harness, level),
			];
			const whyNot = (one: Message): string | undefined => {
				const command = commandOf(one, refused);
				if (command !== undefined) return notGiven(title, command);
				if (one.timestamp <= stored.told) return undefined;
				return live !== undefined && !live.takesPictures && hasPictures(one) ? noPictures(title) : undefined;
			};
			const reasons = messages.flatMap((one) => (one.timestamp > known ? (whyNot(one) ?? []) : []));
			if (live === undefined && reasons[0] !== undefined) {
				await keep({ told: newest });
				throw new Error(reasons[0]);
			}
			// A command that isn't given isn't retold later either.
			const fitting = messages.filter((one) => whyNot(one) === undefined);
			const isNews = reasons.length === 0 ? news : isNewIn(fitting, known);
			for (const reason of new Set(reasons)) out.note(`${reason}\n\n`);
			if (
				(turn?.running === true && turn.steers && turn.level === level) ||
				((turn?.running === true || turn?.lingers === true) && !isNews)
			) {
				if (isNews) await turn.steer(promptOf(toldOf(fitting, stored.told, harness), title, turn), stored.told);
				if (news) await keep({ told: newest });
			} else if (
				turn?.running === true &&
				turn.level === level &&
				turn.leads &&
				leads &&
				fitting.every((one) => one.timestamp <= known || one.role !== "user" || !isByPerson(one))
			) {
				// What the agents it started report waits for the end of its turn: it may be about to start the next one.
				turn.hold(promptOf(toldOf(fitting, known, harness), title, turn), known, newest);
			} else if (turn?.unread !== true || isNews) {
				if (stored.told === 0) this.#checkStart(harness, messages, isSubagent);
				this.#checkLevel(harness, chosen, messages, isSubagent);
				// One that takes nothing in the middle of a turn: what was written meanwhile ends it at this step, and goes
				// on in the next one of the same session.
				const isSteered = turn?.unread === true;
				let left: readonly Json[] = [];
				// It ended its turn and only its own subagents work: this is its next prompt, and they work on.
				const isNext = turn?.lingers === true && turn.level === level && turn.leads === leads;
				if (turn !== undefined && isNext) {
					if (turn.held === 0) ({ left } = await turn.givenBack());
				} else if (turn !== undefined && isSteered) {
					await turn.cancel();
					// Kept as told, but it didn't take it. What was held isn't kept so: it is told below by itself.
					if (turn.held === 0) ({ left } = await turn.givenBack());
					for (const event of turn.rest())
						if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
					// How much it may do changed: it starts anew for that, in the same session of its own.
					if (turn.level !== level || turn.leads !== leads) leave();
				}
				if (this.#slots.isFull(conversation, limit))
					out.said(
						"thought",
						`${title} waits: ${settings.atOnce} ${settings.atOnce === 1 ? "harness is" : "harnesses are"} at work in this session already, as many as its settings allow.\n\n`,
					);
				await this.#slots.take(conversation, limit, signal);
				try {
					if (turn === undefined) {
						const started = await this.#start(harness, level, conversation, { isSubagent, leads }, signal);
						started.isHere = settings.device !== "" && started.machine === settings.device;
						turn = started;
						this.#turns.set(conversation, started);
						this.#follow(started, conversation);
					}
					const opened = await turn.open(stored.session);
					signal?.throwIfAborted();
					await this.#choose(turn, conversation, picked, options?.reasoning);
					const other = otherwise(turn);
					if (other !== undefined) out.said("thought", `${other}\n\n`);
					const { asked, is, why } = turn.permission;
					if (why !== "")
						out.said(
							"thought",
							`${title} refused to work ${asked === "bypass" ? "without asking" : `in its mode for that permission (${asked})`}: ${why}. So it ${is === "ask" ? "asks first" : "works in another mode"}.\n\n`,
						);
					const told = toldOf(fitting, opened.fresh ? 0 : stored.told, harness);
					const isCut = stored.isOpen && !isSteered;
					await keep({ session: opened.session, told: newest, isOpen: true });
					const prompt = promptOf(told, title, turn, [
						told.isTask && opened.fresh ? FOR_AN_AGENT : "",
						told.before,
						isCut ? CUT : "",
						isCut && leads ? aboutChildren(await this.#childrenOf(conversation)) : "",
					]);
					turn.start([...left, ...prompt], () => this.#slots.give(conversation));
				} catch (error) {
					this.#slots.give(conversation);
					throw error;
				}
			}
			const under = turn!;
			for (;;) {
				// What is written meanwhile would wait for the end of this answer, though nothing is asked of the harness.
				if (under.lingers && watch === undefined) watch = await this.#watchInbox(conversation, () => under.look());
				const event = await under.next(signal, () => under.lingers && watch?.isCalled() === true);
				if (event === undefined) {
					// With a step Pi's run goes on, and takes it in. An answer would end it: a subagent's would be reported.
					return out.steps([under.mark()], harness);
				}
				if (event.kind === "text" || event.kind === "thought") {
					out.said(event.kind, event.text);
					continue;
				}
				if (under.usage !== undefined) out.used(under.usage.used, await this.#spent(under, conversation));
				if (event.kind === "step") return out.steps([event.step, ...under.together()], harness);
				if (event.kind === "lead") {
					const { id, call } = event;
					const done = leads
						? await this.#lead(under, picked, options?.reasoning, conversation, call, signal)
						: { answer: notDone("A person switched off that harnesses start others. Nothing was done.") };
					if ("answer" in done) {
						under.answer(id, done.answer, false);
						continue;
					}
					if (done.undo !== undefined) this.#undo.set(id, done.undo);
					return out.call(id, CODEMODE_TOOL_NAME, { code: done.code });
				}
				if (event.kind === "failed") throw event.error;
				if (event.reason === "cancelled") {
					await this.#endTurn(under, keep);
					out.note(endOf(title, event.reason, under));
					await told(under);
					return out.done("stop");
				}
				const { left, isUnsure } = await under.givenBack();
				if (left.length > 0) {
					await this.#slots.take(conversation, limit, signal);
					if (under.held > 0) await keep({ told: under.held });
					under.start(left, () => this.#slots.give(conversation));
					continue;
				}
				if (isUnsure)
					out.note(
						`${title} didn't say whether it took what you wrote while it worked. If its answer leaves it out, send it again.`,
					);
				if (event.goesOn) {
					if (event.reason !== "end_turn") out.note(endOf(title, event.reason, under));
					out.apart();
					continue;
				}
				await keep({ isOpen: false });
				if (event.why !== "") out.note(event.why);
				const place = await under.place?.();
				if (place !== undefined && place !== "") out.note(place);
				if (event.reason !== "end_turn") out.note(endOf(title, event.reason, under));
				await told(under);
				return out.done(event.reason === "max_tokens" ? "length" : "stop");
			}
		} catch (error) {
			// Stopped or failed is over for good: the next message starts a turn of its own.
			if (!this.#isEnding) {
				// Nobody reads what it would still say.
				if (turn?.lingers === true) turn.close();
				await this.#endTurn(turn, keep);
				await told(turn);
			}
			throw error;
		} finally {
			watch?.stop();
			signal?.removeEventListener("abort", abort);
		}
	}

	/** Whether something was written to `conversation` that is to reach it at once; `look` hears of each change. */
	async #watchInbox(conversation: ConversationId, look: () => void): Promise<{ isCalled(): boolean; stop(): void }> {
		type Inbox = { readonly items: readonly { readonly mode: string }[] };
		const isIn = ({ items }: Inbox) => items.some(({ mode }) => mode === "steer");
		let isCalled = false;
		const observed = await this.#harness.value!.durable.observeDoc(
			InboxDoc,
			conversation,
			{
				advance: (call) => {
					if (call.kind !== "value") return;
					isCalled = isIn(call.value);
					look();
				},
				end: () => {},
			},
			BACKGROUND_CONTEXT,
		);
		if (observed !== undefined) isCalled ||= isIn(observed.value);
		return { isCalled: () => isCalled, stop: () => observed?.detach() };
	}

	/** Resolves once `conversation` may do less than `level`, or something that can't be compared, with that in words. */
	async #lessThan(
		level: Level,
		harness: HarnessId,
		conversation: ConversationId,
		signal: AbortSignal,
	): Promise<string> {
		const { session, host } = this.#runtime.value;
		await chord(
			async (ctx) => {
				const held = await ctx.get(LevelNow, { session, conversation: conversationKey(conversation) });
				await until(
					withTicks(held, "read")!.level,
					(now) => {
						const next = now === null ? level : offeredLevel(harness, now);
						// What a harness's own settings allow isn't known here, so it may be less.
						return next !== level && (next === "own" || rankOf(next) < rankOf(level));
					},
					ctx,
				);
			},
			withAbortSignal(signal, withChordHost(host, BACKGROUND_CONTEXT)),
		);
		return "a person chose that this chat may do less.";
	}

	/** How much this turn may do unasked, as the server keeps it (`permissions-server.ts`). */
	async #levelOf(
		harness: HarnessId,
		conversation: ConversationId,
		messages: readonly Message[],
		{
			hasWorked,
			isSubagent,
			branchOf,
		}: { readonly hasWorked: boolean; readonly isSubagent: boolean; readonly branchOf: ConversationKey | null },
		signal: AbortSignal | undefined,
	): Promise<Level> {
		const { session, host } = this.#runtime.value;
		const own = withChordHost(host, BACKGROUND_CONTEXT);
		const isStart = !messages.some(({ role }) => role === "assistant");
		const said = messages.findLast((one) => one.role === "user");
		const { level } = await chord(
			async (ctx) =>
				(await ctx.get(TurnPermission, { session })).of(
					{
						conversation: conversationKey(conversation),
						harness,
						person: isStart && !isSubagent && said !== undefined ? personOf(said) : "",
						hasWorked,
						branchOf,
						parent: isSubagent ? await this.#parentOf(conversation) : null,
					},
					ctx,
				),
			signal === undefined ? own : withAbortSignal(signal, own),
		);
		return level;
	}

	/** The chat subagents are started from, and the harness that works or worked there. */
	async #parentOf(
		conversation: ConversationId,
	): Promise<{ conversation: ConversationKey; harness: HarnessId | null }> {
		const settings = this.#settings.value;
		if (settings?.known !== true) throw new Error("The session isn't ready yet. Send it again.");
		const { main } = settings;
		const modelOf = (one: ConversationKey) => settings.conversations.get(one)?.model ?? settings.model;
		const model = modelOf(main);
		// This one runs on our provider, so its choice names it as choices do.
		const isOurs = model != null && model.provider === modelOf(conversationKey(conversation))?.provider;
		const now = isOurs ? harnessIn(model.model) : undefined;
		if (now !== undefined) return { conversation: main, harness: now };
		const worked = await this.#harness.value!.durable.commit(async (tx) => {
			const { sessions } = await tx.doc(SessionsDoc, conversationId(main));
			const told = HARNESS_IDS.map((harness) => ({ harness, at: sessions[harness]?.told ?? 0 }));
			return told.filter(({ at }) => at > 0).sort((a, b) => b.at - a.at)[0]?.harness;
		}, BACKGROUND_CONTEXT);
		return { conversation: main, harness: worked ?? null };
	}

	/** The session's main conversation, once it is known. */
	#mainOf(): ConversationKey | undefined {
		const settings = this.#settings.value;
		return settings?.known === true ? settings.main : undefined;
	}

	/** Gives the harness what came of its call, and takes back what a failed one had made. */
	async #led(
		turn: HarnessTurns | undefined,
		conversation: ConversationId,
		result: Extract<Message, { role: "toolResult" }>,
	): Promise<void> {
		const { toolCallId: id, isError, content } = result;
		if (!id.startsWith("lead_")) return;
		const undo = this.#undo.get(id);
		this.#undo.delete(id);
		if (isError)
			await undo?.().catch((error: unknown) =>
				reportError("harnesses: a worktree nobody uses", error, BACKGROUND_CONTEXT),
			);
		// Without what code mode says of its script.
		const text = content
			.map((part) => (part.type === "text" ? part.text : ""))
			.join("")
			.replace(/^Script [\s\S]*?\nOutput:\n/, "");
		// Noted before the harness hears of it, and after a restart too, as Pi keeps what the script answered.
		const started = isError || this.#noted.has(id) ? undefined : startedIn(text);
		if (started !== undefined)
			await this.#harness.value!.durable.commit(async (tx) => {
				const led = await tx.doc(LedDoc, conversation);
				if (!led.started.includes(started)) led.started.push(started);
			}, BACKGROUND_CONTEXT);
		this.#noted.add(id);
		turn?.answer(id, { isError, text });
	}

	/** The subagents of `main` that a harness works on, and those of Pi's that one started there, as they are now. */
	async #childrenOf(main: ConversationId): Promise<Child[]> {
		const settings = this.#settings.value;
		if (settings?.known !== true) return [];
		const modelOf = (one: ConversationKey) => settings.conversations.get(one)?.model ?? settings.model;
		const provider = modelOf(conversationKey(main))?.provider;
		const all = [...settings.conversations].flatMap(([key, { name, archived, location }]) => {
			const model = modelOf(key);
			if (name === undefined || archived === true || model == null) return [];
			const isPis = model.provider !== provider || harnessIn(model.model) === undefined;
			return [{ key, name, isPis, model: isPis ? pisModel(model.provider, model.model) : model.model, location }];
		});
		const here = settings.conversations.get(conversationKey(main))?.location ?? settings.location;
		return this.#harness.value!.durable.commit(async (tx) => {
			const { started } = await tx.doc(LedDoc, main);
			// One may be done before the harness that started it is back after a restart: what it reports waits here then.
			const reports = new Set<string>();
			for (const item of (await tx.doc(InboxDoc, main)).items) {
				const author = item.mode === "write" ? undefined : inputAuthor(item.entry);
				if (author?.kind === "subagent") reports.add(author.conversation);
			}
			const children: Child[] = [];
			for (const { key, name, isPis, model, location } of all) {
				if (isPis && !started.includes(key)) continue;
				const { run } = await tx.doc(LiveDoc, conversationId(key));
				children.push({
					conversation: key,
					name,
					model,
					isPis,
					// One on another machine shares no folder with it.
					folder:
						location == null || location.folder === here?.folder
							? null
							: location.machine === here?.machine
								? location.folder
								: "",
					isWorking: run !== undefined,
					hasReport: reports.has(key),
					waits: this.#turns.get(conversationId(key))?.waits ?? "",
				});
			}
			return children;
		}, BACKGROUND_CONTEXT);
	}

	/** Makes a script of what the harness of `conversation` asks for, or refuses it (`children.ts`). */
	async #lead(
		turn: HarnessTurns,
		picked: Picked,
		effort: SimpleStreamOptions["reasoning"],
		conversation: ConversationId,
		call: LeadCall,
		signal: AbortSignal | undefined,
	): Promise<Awaited<ReturnType<typeof lead>>> {
		const settings = this.#settings.value;
		const key = conversationKey(conversation);
		const own = settings?.known === true ? (settings.conversations.get(key)?.model ?? settings.model) : null;
		// Between two pieces a person may have gone on with another model: then it leads no more, nor starts one on that.
		const isOurs = own != null && own.provider === turn.provider && harnessIn(own.model) === turn.harness;
		if (settings?.known !== true || !isOurs)
			return { answer: notDone("This chat goes on with another model. Nothing was done.") };
		const { env } = await this.#placeOf(turn.harness, conversation, signal);
		const leader: Leader = {
			provider: own.provider,
			model: picked.id,
			effort: effort ?? "off",
			harness: turn.harness,
			level: turn.level,
			folder: env.cwd,
			shell: this.#shellIn(env),
			children: () => this.#childrenOf(conversation),
			offered: async () => {
				const { session, host } = this.#runtime.value;
				return chord(
					async (ctx) => (await ctx.get(SessionModels, { workspace: session, agents: "own" })).list!({}, ctx),
					withChordHost(host, BACKGROUND_CONTEXT),
				);
			},
			isTaken: (name) => {
				const now = this.#settings.value;
				return (
					now?.known === true &&
					[...now.conversations.values()].some((one) => one.name === name && one.archived !== true)
				);
			},
		};
		try {
			const done = await lead(call, leader);
			// Stopped meanwhile: nothing is started any more.
			if (signal?.aborted === true && "undo" in done) await done.undo?.();
			signal?.throwIfAborted();
			return done;
		} catch (error) {
			signal?.throwIfAborted();
			return { answer: notDone(error instanceof Error ? error.message : String(error)) };
		}
	}

	/** Tells the chat it was started from, once in a turn, that a subagent waits for a person. */
	async tellWaits(conversation: ConversationId, request: string, title: string): Promise<void> {
		const settings = this.#settings.value;
		const turn = this.#turns.get(conversation);
		const name =
			settings?.known === true ? settings.conversations.get(conversationKey(conversation))?.name : undefined;
		if (turn === undefined || name === undefined || this.#toldWaits.get(conversation) === turn.count) return;
		this.#toldWaits.set(conversation, turn.count);
		const text =
			`Your subagent ${name} waits for a person's answer before it goes on: ${title.slice(0, 200)}. The question is in the ` +
			"Inbox and in its own chat. You can't answer it. Tell the person if they don't know, and don't wait or ask again: it reports by itself.";
		await this.#harness.value?.submit(
			undefined,
			{
				text,
				requestId: `${harnessesPlugin.id("waits")}:${request}`,
				author: { kind: "plugin", plugin: harnessesPlugin.name, name: PROVIDER_NAME },
				whenBusy: "steer",
			},
			withChordHost(this.#runtime.value.host, BACKGROUND_CONTEXT),
		);
	}

	/** The turn is over early: a message given in it that the harness didn't take is told again with the next one. */
	async #endTurn(
		turn: HarnessTurns | undefined,
		keep: (change: Partial<typeof NEW_SESSION>) => Promise<unknown>,
	): Promise<void> {
		const told = await turn?.toldUntil();
		await keep({ isOpen: false, ...(told !== undefined && { told }) });
	}

	/** Keeps what `turn`'s harness tells of itself for the page, and tells the server of its models. */
	#follow(turn: HarnessTurns, conversation: ConversationId): void {
		let timer: NodeJS.Timeout | undefined;
		let kept = "";
		const keep = async () => {
			clearTimeout(timer);
			timer = undefined;
			if (this.#isEnding || this.#turns.get(conversation) !== turn) return;
			const learning = this.#learn(turn);
			const now: Now = {
				harness: turn.harness,
				commands: [...turn.commands],
				limits: [...turn.limits],
				plan: [...turn.plan],
				mode: turn.mode,
				steers: turn.steers ? "yes" : "no",
				runs: turn.runs,
				asked: turn.asked ?? null,
				why: turn.why,
				permission: turn.permission,
				waits: turn.waits,
			};
			if (kept === JSON.stringify(now)) return learning;
			kept = JSON.stringify(now);
			await this.#harness.value?.durable.commit(async (tx) => {
				(await tx.doc(NowDoc, conversation)).now = now;
			}, BACKGROUND_CONTEXT);
			return learning;
		};
		const tell = () => keep().catch((error: unknown) => reportError("harnesses: news", error, BACKGROUND_CONTEXT));
		turn.changed = () => {
			timer ??= setTimeout(() => void tell(), KEEP_MS);
			timer.unref();
		};
		turn.tell = tell;
	}

	/** Tells the server what is new of the harness's models: the pickers list them from then on. */
	async #learn(turn: HarnessTurns): Promise<void> {
		const { harness, known, usage, machine } = turn;
		const size = usage?.size ?? 0;
		const before = this.#learned.get(harness);
		const now = learned(
			before ?? UNKNOWN,
			{
				...known,
				models: known.models.map((one) => (one.isUsed ? { ...one, window: size } : one)),
				window: turn.isByItself ? size : 0,
			},
			{ machine, isList: false, at: 0 },
		);
		if (JSON.stringify(before) === JSON.stringify(now)) return;
		this.#learned.set(harness, now);
		const context = withChordHost(this.#runtime.value.host, BACKGROUND_CONTEXT);
		await chord(
			async (ctx) => (await ctx.get(HarnessModels, {})).learn({ harness, known: now, machine, isList: false }, ctx),
			context,
		).catch((error: unknown) => {
			this.#learned.delete(harness);
			// The session is over: the next one tells it.
			const isOver = this.#isEnding || (isChordError(error) && error.code === "released");
			if (!isOver) reportError("harnesses: its models", error, BACKGROUND_CONTEXT);
		});
	}

	/** Has the harness answer with what was picked at the effort asked for, or with what it had by itself. */
	async #choose(
		turn: HarnessTurns,
		conversation: ConversationId,
		{ model, speed, hasNone }: Picked,
		level: SimpleStreamOptions["reasoning"],
	): Promise<void> {
		const { harness, chosen } = turn;
		const itself = await this.#harness.value!.durable.commit(async (tx) => {
			const { own } = await tx.doc(NowDoc, conversation);
			own[harness] ??= chosen;
			return { ...own[harness] };
		}, BACKGROUND_CONTEXT);
		turn.isByItself = model === "";
		if (model === "") return turn.restore(itself);
		// No effort asked for is "none" where it has that, else whatever it takes by itself.
		await turn.pick({ model, speed }, level ?? (hasNone ? "off" : undefined), itself.effort);
	}

	/** What the harness's session cost since it was last asked, in dollars. */
	#spent({ harness, usage }: HarnessTurns, conversation: ConversationId): Promise<number> {
		const cost = usage?.cost;
		if (cost === undefined) return Promise.resolve(0);
		return this.#harness.value!.durable.commit(async (tx) => {
			const { spent } = await tx.doc(NowDoc, conversation);
			const before = spent[harness] ?? 0;
			spent[harness] = cost;
			// A session opened again may count from nothing.
			return cost >= before ? cost - before : cost;
		}, BACKGROUND_CONTEXT);
	}

	/** Refuses a harness that would take over in the middle of an answer or be told what a subagent did before it. */
	#checkStart(harness: HarnessId, messages: readonly Message[], isSubagent: boolean): void {
		const { title } = HARNESSES[harness];
		if (!endsInMessage(messages))
			throw new Error(
				`${title} can't take over in the middle of an answer. Send a message, and it goes on from there.`,
			);
		if (isSubagent && messages.some(({ role }) => role === "assistant"))
			throw new Error(`${title} gets only a task. Start a new subagent on it instead of changing this one's model.`);
	}

	/** Refuses a level the harness can't keep to: one it has no mode for, and asking first where it acts all the same. */
	#checkLevel(harness: HarnessId, level: Level, messages: readonly Message[], isSubagent: boolean): void {
		const { title, starts } = HARNESSES[harness];
		if (level === "own") return;
		const start = starts[offeredLevel(harness, level)];
		if (start === undefined)
			throw new Error(
				`${title} has no mode for this chat's permission. A person can choose another one beside its model.`,
			);
		if (start.unasked !== undefined && level === "ask" && (isSubagent || toldOf(messages, 0, harness).isForAgent))
			throw new Error(
				`${title} changes files without asking also where it is to ask first, so an agent can't start it here. A person can choose another permission: for this chat beside the model, or for all new ones in Global's settings, Agent harnesses.`,
			);
	}

	/** The folder and the machine `conversation` works on, while the agents may work there. */
	async #placeOf(harness: HarnessId, conversation: ConversationId, signal: AbortSignal | undefined) {
		const { title } = HARNESSES[harness];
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
		return { env, location };
	}

	/** Runs short commands in `env`, each for a minute at most. */
	#shellIn(env: Env): Shell {
		const context = withChordHost(this.#runtime.value.host, BACKGROUND_CONTEXT);
		return async (script, args) => {
			const said = { out: "", err: "" };
			const reads = (to: "out" | "err") => {
				const decoder = new TextDecoder();
				return (bytes: Uint8Array) => {
					said[to] = (said[to] + decoder.decode(bytes, { stream: true })).slice(0, SHELL_MAX);
				};
			};
			// Git may stand where only a login shell looks.
			const line = `PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; export PATH\n${script}`;
			const program = await this.#starter.value.start(
				env,
				{ argv: ["/bin/sh", "-c", line, "sh", ...args], onStdout: reads("out"), onStderr: reads("err") },
				context,
			);
			program.closeStdin();
			let isLate = false;
			const late = setTimeout(() => {
				isLate = true;
				program.close();
			}, SHELL_MS);
			try {
				const code = await program.exited;
				if (isLate) throw new Error("It took longer than a minute, so it was stopped.");
				return { code, ...said };
			} finally {
				clearTimeout(late);
			}
		};
	}

	/** A harness for `conversation`, where that works. */
	async #start(
		harness: HarnessId,
		level: Level,
		conversation: ConversationId,
		{ isSubagent, leads }: { readonly isSubagent: boolean; readonly leads: boolean },
		signal: AbortSignal | undefined,
	): Promise<HarnessTurns> {
		const { starts, notInApp } = HARNESSES[harness];
		const { args = [], env: variables } = (level === "own" ? undefined : starts[level]) ?? {};
		const { env, location } = await this.#placeOf(harness, conversation, signal);
		const own = withChordHost(this.#runtime.value.host, BACKGROUND_CONTEXT);
		const launch: Launch = async (argv, _cwd, { stdout, stderr }) => {
			const program = await this.#starter.value.start(
				env,
				{
					argv: withLoginPath([...argv, ...args], notInApp),
					onStdout: stdout,
					onStderr: stderr,
					...(variables !== undefined ? { env: variables } : {}),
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
		const turns = new HarnessTurns(harness, level, env.cwd, launch, leads);
		const { durable } = this.#harness.value!;
		await loadOwn(turns.own, durable, conversation);
		turns.chat = conversationKey(conversation);
		let works = false;
		turns.worksOn = (isWorking) => {
			works = isWorking;
			const count = () => {
				if (works) this.#worksOn.add(turns);
				else this.#worksOn.delete(turns);
				// With the plugin's end its count goes too.
				if (!this.#isEnding) this.#busy(this.#worksOn.size);
			};
			// At the end of it all nothing can be kept any more: what stood as at work is read as cut.
			if (isWorking || this.#isEnding) count();
			// The worker may stop as soon as nothing is at work: how the last one ended has to be kept before.
			else void turns.keepOwn().finally(count);
		};
		turns.lessAllowed = (signal) => this.#lessThan(level, harness, conversation, signal);
		turns.keepOwn = keepOwn(turns.own, durable, conversation, () => this.#isEnding);
		turns.machine = location.machine;
		const settings = this.#settings.value;
		// What answers now is this provider, so the choice names it.
		if (settings?.known === true)
			turns.provider =
				(settings.conversations.get(conversationKey(conversation))?.model ?? settings.model)?.provider ?? "";
		// Who started it reads where its work is, whatever it says of that itself.
		if (isSubagent && isOurs(env.cwd))
			turns.place = async () => {
				const tree = await worktreeAt(this.#shellIn(env), env.cwd).catch(() => undefined);
				return tree === undefined
					? ""
					: `Where the work is: ${tree.branch === "" ? "no branch" : `the branch ${tree.branch}`}, in ${tree.top}. Nobody merged or removed it.`;
			};
		return turns;
	}
}

/** That it works at another effort or speed than was chosen, for who reads the answer. */
function otherwise({ harness, asked, runs, why }: HarnessTurns): string | undefined {
	if (asked === undefined) return undefined;
	const words = ({ effort, speed }: Choice) =>
		[effort, speed || "normal speed"].filter((one) => one !== "").join(", ");
	return `${HARNESSES[harness].title} works with ${runs.model} (${words(runs)}), not as chosen (${words(asked)})${why === "" ? "" : `: ${why}`}.`;
}

/**
 * Until the news of `turn` is kept: a session at rest may go to sleep right after its answer, and what waits then is lost. An
 * answer never waits long for it.
 */
async function told(turn: HarnessTurns | undefined): Promise<void> {
	let late: NodeJS.Timeout | undefined;
	const time = new Promise<void>((resolve) => {
		late = setTimeout(resolve, TELL_MS);
	});
	await Promise.race([Promise.all([turn?.tell(), turn?.keepOwn()]), time]);
	clearTimeout(late);
}

const isNewIn = (messages: readonly Message[], told: number) =>
	messages.some(({ role, timestamp }) => role === "user" && timestamp > told);

const hasPictures = ({ role, content }: Message): boolean =>
	role === "user" && Array.isArray(content) && content.some((part) => part.type === "image");

const noPictures = (title: string) =>
	`${title} takes no pictures, so it wasn't given that message. Send it again without them.`;

/** The command of `refused` a person's message starts with. An agent's words are never a command. */
function commandOf(message: Message, refused: readonly string[]): string | undefined {
	if (message.role !== "user" || !isByPerson(message)) return undefined;
	const name = /^\s*\/([\w-]+)/.exec(saidIn(message))?.[1]?.toLowerCase();
	return name !== undefined && refused.includes(name) ? name : undefined;
}

const notGiven = (title: string, command: string) =>
	`/${command} wasn't given to ${title}: from here nobody signs it in or out or sends its work to its cloud, and what it may do without asking is chosen with the button beside its model. Sign in with its own command in a terminal.`;

/** What a harness is given: `before`, then the words and the pictures of what was told now. */
function promptOf(told: Told, title: string, turn: HarnessTurns, before: readonly string[] = []): Json[] {
	if (told.pictures.length > 0 && !turn.takesPictures)
		throw new Error(`${title} takes no pictures. Send your message again without them.`);
	// A first word such as "/mode" would be a command of the harness: only a person gives those.
	const now = told.isForAgent && /^\s*[/!#]/.test(told.now) ? `The message:\n${told.now}` : told.now;
	const text = [...before, now].filter((part) => part !== "").join("\n\n");
	const words = text === "" && told.pictures.length === 0 ? "Go on from where you stopped." : text;
	return [...told.pictures, ...(words === "" ? [] : [{ type: "text", text: words }])];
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
