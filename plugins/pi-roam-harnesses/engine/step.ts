// The step tool: a harness's tool call as a call of Pi's. The harness makes it with its own tools; this waits for it,
// asks people what the harness asks, and gives what came of it. Only a harness's provider makes these calls.

import {
	type Context,
	type JsonObject,
	obj,
	type RegistryValue,
	type RequestId,
	reportError,
	SessionRequestWrites,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationId,
	chord,
	RequestSettled,
	raiseAsAgents,
	type WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { HARNESSES } from "../harnesses.ts";
import { type Given, HarnessFields, HarnessQuestion, STEP_TOOL } from "./contract.ts";
import { detailOf, type HarnessTurns, isOver, type Step } from "./turn.ts";

/** How often a step that waits for a person looks whether its harness still runs: a restart ended it. */
const LOOK_MS = 60_000;
/** The most a step's card keeps of what it was asked to do. */
const INPUT_MAX = 20_000;

/** What a step's card shows: what it was asked to do, or the changes it made. */
export type StepDetails = { readonly input: string; readonly language: string };

const detailsOf = ({ kind, input, changes }: Step): StepDetails & JsonObject => {
	if (changes !== "") return { input: changes.slice(0, INPUT_MAX), language: "diff" };
	const asked = input === undefined || JSON.stringify(input) === "{}" ? "" : detailOf(input);
	const isCommand = kind === "execute" && !asked.startsWith("{");
	return { input: asked.slice(0, INPUT_MAX), language: isCommand ? "bash" : "json" };
};

const failed = (text: string, details?: JsonObject) => ({
	output: [{ type: "text" as const, text }],
	structuredOutput: text,
	isError: true,
	...(details === undefined ? {} : { details }),
});

export function stepTool(
	runtime: RegistryValue<WorkerRuntime>,
	turnOf: (conversation: ConversationId) => HarnessTurns | undefined,
	/** Hears that a step waits for a person. */
	waits: (conversation: ConversationId, request: string, title: string) => Promise<void>,
) {
	const withdraw = async (request: RequestId, context: Context): Promise<void> => {
		const { session } = runtime.value;
		await chord(
			async (ctx) => (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx),
			context,
			// Only the question would stay.
		).catch(() => {});
	};
	const askedIn = (checkpoint: unknown) => (checkpoint as { readonly request: RequestId } | undefined)?.request;
	return defineTool({
		name: STEP_TOOL,
		direct: true,
		description: "A step of the agent harness that answers here. Only the harness makes these calls.",
		parameters: obj({ step: str(), harness: str(), title: str(), kind: str(), file: str() }),
		structuredOutputSchema: str(),
		execute: async ({ step: key }, api, context) => {
			const turn = turnOf(api.conversationId);
			const step = turn?.step(key);
			const asked = askedIn(api.checkpoint);
			if (turn === undefined || step === undefined) {
				// A restart ended the harness while a person was asked: nobody needs the answer any more.
				if (asked !== undefined) await withdraw(asked, context);
				return failed("Pi restarted during this step. The harness goes on in the next ones.");
			}
			const { title } = HARNESSES[turn.harness];
			const signal = context.abortSignal;
			const stop = () => void turn.cancel();
			signal?.addEventListener("abort", stop, { once: true });
			try {
				let told = "";
				for (;;) {
					const details = detailsOf(step);
					if (told !== JSON.stringify(details)) {
						told = JSON.stringify(details);
						await api.details(details, context);
					}
					const { question } = step;
					if (question !== undefined && !step.asked) {
						const { detail, options, form } = question;
						const { harness } = turn;
						const { request } =
							form === undefined
								? await raiseAsAgents(
										HarnessQuestion,
										{
											input: { harness, title: step.title, detail, options: [...options] },
											why: `${title} asks before it does this.`,
										},
										context,
									)
								: await raiseAsAgents(
										HarnessFields,
										{
											input: { harness, title: step.title, fields: form.fields.map((one) => ({ ...one })) },
											why: `${title} has questions.`,
										},
										context,
									);
						const settled = await api.readSignal(RequestSettled, request, context);
						if (settled?.kind !== "value") {
							// It waits all the same when its parent can't be told.
							await waits(api.conversationId, request, step.title).catch((error: unknown) =>
								reportError("harnesses: telling that a subagent waits", error, context),
							);
							return {
								kind: "sleep" as const,
								checkpoint: { request },
								signals: [RequestSettled.key(request)],
								until: api.now() + LOOK_MS,
							};
						}
						const { status, result } = settled.value;
						if (form !== undefined) {
							const said = result as { isAnswered?: boolean; given?: Given[] } | undefined;
							form.fill(status === "resolved" && said?.isAnswered === true ? said.given : undefined);
							continue;
						}
						const chosen =
							status === "resolved" ? (result as { option?: string } | undefined)?.option : undefined;
						// Declined, or nobody answered in time: the harness's own "no", where it has one.
						question.settle(
							options.find(({ id }) => id === chosen)?.id ?? options.find(({ allows }) => !allows)?.id,
						);
						continue;
					}
					if (isOver(step)) break;
					if (question !== undefined || turn.hides(step)) {
						turn.pass(step);
						const text = step.output || "It goes on in the next steps.";
						return { output: [{ type: "text" as const, text }], structuredOutput: text, details };
					}
					const { news } = step;
					await turn.until(
						() => step.news !== news || step.question !== undefined || isOver(step) || turn.hides(step),
						signal,
					);
				}
			} finally {
				signal?.removeEventListener("abort", stop);
			}
			// Its turn ended while a person was asked. One answered already stays as it is.
			if (asked !== undefined) await withdraw(asked, context);
			const details = detailsOf(step);
			if (step.refused) return failed("A person said no to this.", details);
			if (step.status === "cancelled") return failed(step.output || "It was stopped.", details);
			if (step.status === "failed") return failed(step.output || "It failed.", details);
			return { output: [{ type: "text" as const, text: step.output }], structuredOutput: step.output, details };
		},
		// Stopped while a person was asked.
		cancel: async (_args, api, context) => {
			await turnOf(api.conversationId)?.cancel();
			const asked = askedIn(api.checkpoint);
			if (asked !== undefined) await withdraw(asked, context);
		},
	});
}
