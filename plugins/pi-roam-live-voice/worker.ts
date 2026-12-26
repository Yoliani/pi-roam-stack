import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	forbidden,
	type SessionId,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	type InterfaceHeld,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { spokenPrompts, VoicePrompts } from "./ask-prompts.ts";
import { authorizeVoice } from "./auth.ts";
import { voiceChannel } from "./channel.ts";
import { VoiceChannel, type VoiceEvent, VoiceSettingsKind } from "./contract.ts";
import { callRecord, latestMessages, type SpokenTasks, taskDelivery, voiceMessages } from "./conversation.ts";
import { start as dictation } from "./dictation.ts";
import { start as gemini } from "./gemini.ts";
import { start as grok } from "./grok.ts";
import { start as openai } from "./openai.ts";
import { voicePlugin } from "./plugin.ts";
import { followVoiceProgress } from "./progress.ts";
import { callInstructions } from "./prompt.ts";
import { alternateVoice, type VoiceSettings } from "./settings.ts";
import { summarizeVoiceContext, summaryFeed } from "./summary.ts";
import { toolbox, type VoiceTool, VoiceTools, voiceToolProblem } from "./tools.ts";
import { liveCalls, transferTool } from "./transfer.ts";

const adapters = { openai, grok, gemini, dictation };

export default defineFacet((host, self) => {
	let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
	thingHarness(self, ModelProvider, (held) => {
		providers = held;
		return {};
	});
	let currentSettings: VoiceSettings | null = null;
	const listeners = new Set<() => void>();
	function publish(settings: VoiceSettings | null) {
		currentSettings = settings;
		for (const sync of listeners) sync();
	}
	const calls = liveCalls();
	let sessionSettings: () => SessionSettings | undefined | null = () => undefined;
	contribute(host, voicePlugin.id("transfers"), (part) => {
		const state = part.registry(SessionSettings);
		sessionSettings = () => state.value;
	});
	thingHarness(self, VoiceSettingsKind, (things, { here }) => {
		const nearest = things.at(-1);
		const use = nearest && withTicks(nearest.ref, "use");
		if (!use) return {};
		const value = use.settings.value;
		const observe = againWhen([use.settings], JSON.stringify);
		return {
			description: "Voice calls: pass the caller to another agent.",
			tools: [
				transferTool({
					session: here.info.value.workspace as SessionId,
					sessionName: () => here.info.value.name,
					settings: () => sessionSettings(),
					calls,
				}),
			],
			again(refresh) {
				publish(value);
				const stop = observe(refresh);
				return () => {
					stop();
					if (currentSettings === value) publish(null);
				};
			},
		};
	});
	const prompts = spokenPrompts();
	contribute(host, voicePlugin.id("ask-prompts"), (part) => {
		part.contribute(VoicePrompts, prompts.report);
	});
	host.serve(VoiceTools, {
		compose(table, { report }) {
			const tools: VoiceTool[] = [];
			for (const { plugin, value } of table)
				for (const tool of value) {
					const problem = voiceToolProblem(tool, tools);
					if (problem) report({ message: problem, plugins: [plugin] });
					else tools.push(tool);
				}
			return tools;
		},
	});
	const callers = new Map<string, number>();
	host.serve(
		VoiceChannel,
		({ session, conversation }, principal, _grant, obj) => {
			const models = obj.get(SessionModels, {
				workspace: session,
				agents: "own",
			});
			const code = obj.registry(ModelProviderCode);
			const harness = obj.registry(SessionHarness);
			const state = obj.registry(SessionSettings);
			const voiceTools = obj.registry(VoiceTools);
			const output = obj.events<VoiceEvent>();
			const channel = voiceChannel(
				(event) => output.emit(event),
				async (request, transport, active) => {
					if (principal?.kind !== "person") throw forbidden("Only people can start Live Voice.");
					// A passed caller still holds the call they are leaving.
					const { mode, offer, arrival } = request;
					const held = callers.get(principal.person) ?? 0;
					if (held > (arrival ? 1 : 0)) throw new Error("Stop Live Voice in the other tab or conversation first.");
					callers.set(principal.person, held + 1);
					const { signal } = transport;
					signal.addEventListener(
						"abort",
						() => {
							const left = (callers.get(principal.person) ?? 1) - 1;
							if (left) callers.set(principal.person, left);
							else callers.delete(principal.person);
						},
						{ once: true },
					);
					const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
					if (!currentSettings) throw forbidden("Live Voice settings unavailable.");
					const settings = arrival?.alternate ? alternateVoice(currentSettings) : currentSettings;
					const rtc = mode === "call" && settings.provider === "openai";
					if (rtc !== !!offer) throw new Error("Unexpected voice connection type.");
					const open = await until(harness, (value) => !!value, ctx);
					if (!open) throw new Error("Session unavailable.");
					await open.ready(ctx);
					const current = state.value;
					if (!current?.known || current.ended || current.conversations.get(conversation)?.archived)
						throw new Error("Conversation unavailable.");
					const target = await open.durable.conversation(conversationId(conversation), ctx);
					if (!target) throw new Error("Conversation unavailable.");
					const currentProvider = (await target.agent(ctx)).model?.provider;
					const auth = await authorizeVoice(providers, ctx, settings, mode, session, currentProvider);
					transport.conceal(auth.token);
					const tasks: SpokenTasks = { pending: 0, answered: new Set() };
					let context = "";
					let summaries: ReturnType<typeof summaryFeed> | undefined;
					if (mode === "call" && settings.context.model !== "off") {
						// Nobody waits for the summary: the call starts with the latest messages.
						const latest = latestMessages(await voiceMessages(target, ctx));
						context = latest.text;
						summaries = summaryFeed({
							summarize: (signal) =>
								summarizeVoiceContext({
									models,
									providers,
									code: code.value,
									target,
									settings,
									ctx: withAbortSignal(signal, BACKGROUND_CONTEXT),
									signal,
								}),
							signal,
							notice: (message) => transport.emit({ type: "notice", message }),
						});
						if (!latest.whole) {
							context = `The latest messages. A summary of what came before follows during the call.\n${context}`;
							void summaries.make("Summary of the conversation before this call, background only:");
						}
						const stop = await followVoiceProgress({
							target,
							open,
							settings: state,
							ctx,
							active,
							tasks,
							forwardReasoningSummaries: settings.context.forwardReasoningSummaries,
							contextReplaced() {
								if (!settings.context.refreshAfterCompaction) return;
								void summaries?.make("Updated summary of the conversation, background only:");
							},
						});
						if (signal.aborted) stop();
						else signal.addEventListener("abort", stop, { once: true });
					}
					if (arrival) {
						context = [
							context,
							"The caller was just passed here from " +
								arrival.from.name +
								". This is arrival context, not a request." +
								(arrival.note.trim() ? `\n${arrival.note.trim()}` : ""),
						]
							.filter(Boolean)
							.join("\n\n");
						await transport.takeOver();
					}
					const start = adapters[mode === "dictation" ? mode : settings.provider];
					signal.throwIfAborted();
					const record = callRecord(
						target,
						principal.person,
						principal.name,
						arrival &&
							(arrival.from.session === session
								? { agent: arrival.from.agent }
								: { session: arrival.from.session }),
					);
					const deliver = taskDelivery(
						open,
						conversation,
						{
							kind: "person",
							person: principal.person,
							name: principal.name,
						},
						ctx,
						active,
						tasks,
						(pending) => transport.emit({ type: "tasks", pending }),
					);
					let spoke = () => {};
					const live = await start({
						...transport,
						settings,
						auth,
						context,
						...(offer ? { offer } : {}),
						refreshAuth: async () => {
							const fresh = await authorizeVoice(
								providers.filter((item) => item.thing === auth.providerId),
								ctx,
								settings,
								mode,
								session,
							);
							transport.conceal(fresh.token);
							return fresh;
						},
						said(role, text) {
							transport.speaking(role);
							record.said(role, text);
						},
						overheard: record.overheard,
						working: () => tasks.pending > 0,
						spent: (model, usage) => void record.spent(`${auth.providerId}/${model}`, usage),
						instructions: mode === "call" ? callInstructions(settings) : "",
						arrived: !!arrival,
						tools: toolbox(voiceTools.value ?? [], settings.provider, {
							session,
							conversation,
							person: principal.person,
							signal,
						}),
						delegate(...task) {
							spoke();
							return deliver(...task);
						},
					});
					if (!signal.aborted) summaries?.join(live);
					if (mode === "call" && !signal.aborted) {
						const listener = { ...live, announce: (text: string) => (active() ?? live).announce?.(text) };
						prompts.join(listener);
						const call = calls.join(conversation, transport.move);
						spoke = call.spoke;
						signal.addEventListener(
							"abort",
							() => {
								prompts.leave(listener);
								call.leave();
							},
							{ once: true },
						);
					}
					return mode === "call"
						? {
								live,
								notice: (state) => record.notice(state, state === "active" ? arrival : undefined),
								idleMs: settings.idleMinutes === null ? undefined : settings.idleMinutes * 60_000,
							}
						: { live };
				},
			);
			const config = obj.writable(currentSettings);
			const sync = () => config.set(currentSettings);
			obj.open(
				async () => {
					listeners.add(sync);
					sync();
				},
				() => {
					listeners.delete(sync);
					void channel.close();
				},
			);
			return {
				controls: () =>
					obj.derive(
						[config],
						([settings]) =>
							settings && {
								provider: settings.provider,
								dictationMode: settings.dictationMode,
								openaiModel: settings.openai.model,
								manual: settings.gemini.activityDetection === "manual",
							},
					),
				output: () => output,
				start: async (request) => {
					channel.start(request);
					return null;
				},
				input: async (value) => {
					channel.input(value);
					return null;
				},
				stop: async () => {
					await channel.close();
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(VoiceChannel) },
	);
});
