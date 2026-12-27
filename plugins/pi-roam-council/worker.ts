// The plugin on a session's worker: a discussion's calls (`Room`, for the server alone), and the agents' tools.
//
// Pi hands a session's models only to its durable tasks, so each call is one. It is given up when the worker restarts,
// never run again: a call that may have gone out is not made twice.

import {
	type Admission,
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	defineFacet,
	deny,
	type SessionId,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	clampThinkingLevel,
	cleanupSessionResources,
	defineExtension,
	defineTask,
	type Models,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { CouncilKind } from "./contract.ts";
import { type Call, type Reply, Room } from "./own.ts";
import { councilPlugin } from "./plugin.ts";
import { councilTools, DESCRIPTION, INSTRUCTIONS } from "./tools.ts";

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("council: only the server makes a discussion's calls");

/** How long Pi may take to have a named model ready, in ms, and how often to look. */
const READY_MAX = 30_000;
const LOOK = 50;

type Asked = Pick<Call, "model"> & Partial<Call>;

/** One call; without a prompt, only the wait until its model is ready. */
const Ask = defineTask<Asked, { phase: "ask" }, Reply>({
	name: councilPlugin.id("ask"),
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: async ({ input }, runtime, context) => {
			const result = await answerOf(input, () => runtime.models, runtime.signal);
			await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result } }), context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const NOTHING: Reply = { kind: "answered", text: "", cut: false, cost: 0 };

async function answerOf(
	{ model: choice, system = "", prompt, maxTokens = 0 }: Asked,
	modelsNow: () => Models,
	signal: AbortSignal,
): Promise<Reply> {
	const until = Date.now() + READY_MAX;
	let model = modelsNow().getModel(choice.provider, choice.model);
	while (model === undefined) {
		if (Date.now() > until) return { ...NOTHING, kind: "failed", text: "Pi doesn't have this model ready." };
		await new Promise((done) => setTimeout(done, LOOK));
		signal.throwIfAborted();
		model = modelsNow().getModel(choice.provider, choice.model);
	}
	if (prompt === undefined) return NOTHING;
	const level = clampThinkingLevel(model, choice.thinking);
	// Some providers refuse a request without one. A fresh one each time links no call to another.
	const sessionId = uuidv7();
	try {
		const answer = await modelsNow().completeSimple(
			model,
			{
				systemPrompt: system,
				messages: [{ role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() }],
			},
			{
				sessionId,
				signal,
				maxTokens: Math.min(maxTokens, model.maxTokens),
				cacheRetention: "none",
				...(level === "off" ? {} : { reasoning: level }),
			},
		);
		const text = answer.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n")
			.trim();
		const cost = answer.usage.cost.total;
		if (answer.stopReason !== "stop" && answer.stopReason !== "length")
			return { kind: "failed", text: answer.errorMessage ?? "", cut: false, cost };
		return { kind: text === "" ? "failed" : "answered", text, cut: answer.stopReason === "length", cost };
	} finally {
		cleanupSessionResources(sessionId);
	}
}

export default defineFacet((host, self) => {
	thingTools(self, CouncilKind, { description: DESCRIPTION, instructions: INSTRUCTIONS, tools: councilTools });
	self.contribute(HarnessPlugins, [defineExtension({ name: councilPlugin.id("calls"), tasks: [Ask] })]);
	host.serve(
		Room,
		(_params: { readonly session: SessionId }, _principal, _admitted, own) => {
			const harness = own.registry(SessionHarness);
			const run = async (input: Asked, ctx: Context): Promise<Reply> => {
				const open = (await until(harness, (value) => value !== undefined, ctx))!;
				const { durable } = open;
				const root = await durable.root(ctx);
				const task = await root.commit(
					(tx) =>
						tx.createTask(Ask, input, {
							ownership: { kind: "conversation" },
							background: true,
							abandonOnRestart: true,
						}),
					ctx,
				);
				durable.resume();
				// The caller gone, or its time over: the request itself is ended, not only the wait for it.
				const end = () => void durable.abortTask(task, BACKGROUND_CONTEXT).catch(() => {});
				ctx.abortSignal?.addEventListener("abort", end, { once: true });
				if (ctx.abortSignal?.aborted === true) end();
				try {
					const { outcome } = (await durable.waitForTask(task, ctx)).state;
					if (outcome.status === "completed") return outcome.result;
					return {
						...NOTHING,
						kind: "failed",
						text: outcome.status === "failed" ? String(outcome.error?.message ?? "") : "",
					};
				} finally {
					ctx.abortSignal?.removeEventListener("abort", end);
				}
			};
			return {
				has: async (model, ctx) => run({ model }, ctx),
				ask: async (call, ctx) => run(call, ctx),
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
});
