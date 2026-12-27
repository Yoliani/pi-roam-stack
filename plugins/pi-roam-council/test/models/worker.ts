import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessageEvent,
	fauxAssistantMessage,
	fauxProvider,
	lazyStream,
	type Message,
} from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { FOLDER_ENV, type Logged, type Rule, ScriptedProvider, TYPE } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, ScriptedProvider);
	self.contribute(ModelProviderCode, [{ kind: ScriptedProvider.name, load: async () => scripted() }]);
});

const textOf = ({ content }: Message) =>
	typeof content === "string" ? content : content.map((part) => (part.type === "text" ? part.text : "")).join("\n");

function scripted(): Provider {
	return {
		...fauxProvider({ provider: TYPE }).provider,
		streamSimple: (model, context, options) => {
			const folder = options?.env?.[FOLDER_ENV] ?? "";
			const prompt = context.messages
				.filter(({ role }) => role === "user")
				.map(textOf)
				.join("\n");
			const systems = context.messages.filter((message) => message.role === "system");
			const system = systems.map(textOf).join("\n");
			const log = (event: Logged["event"]) => {
				const line: Logged = {
					model: model.id,
					event,
					at: Date.now(),
					system,
					prompt,
					tools: systems.flatMap((message) => message.toolsAdded ?? []).length,
					thinking: options?.reasoning ?? "off",
				};
				appendFileSync(join(folder, "calls.jsonl"), `${JSON.stringify(line)}\n`);
			};
			return lazyStream(model, async () => {
				log("asked");
				const rules = JSON.parse(readFileSync(join(folder, "rules.json"), "utf8")) as Rule[];
				const rule = rules.find(
					(each) => (each.model ?? model.id) === model.id && `${system}\n${prompt}`.includes(each.when ?? ""),
				);
				const signal = options?.signal;
				await new Promise<void>((done) => {
					const timer = setTimeout(done, rule?.ms ?? 0);
					signal?.addEventListener("abort", () => {
						clearTimeout(timer);
						done();
					});
				});
				log(signal?.aborted === true ? "ended" : "answered");
				const faux = fauxProvider({ provider: TYPE });
				faux.setResponses([
					rule?.error !== undefined
						? fauxAssistantMessage("", { stopReason: "error", errorMessage: rule.error })
						: fauxAssistantMessage(rule?.answer ?? `${model.name} answers.`),
				]);
				return priced(faux.provider.streamSimple(model, context, options), rule?.cost ?? 0);
			});
		},
	};
}

/** The faux provider's events, their answer with a price: it charges nothing itself. */
async function* priced(
	events: AsyncIterable<AssistantMessageEvent>,
	total: number,
): AsyncGenerator<AssistantMessageEvent> {
	for await (const event of events) {
		if (event.type !== "done") yield event;
		else {
			const { usage } = event.message;
			yield { ...event, message: { ...event.message, usage: { ...usage, cost: { ...usage.cost, total } } } };
		}
	}
}
