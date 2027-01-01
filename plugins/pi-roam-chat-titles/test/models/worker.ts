// A title request is scripted by words in the messages it names, each in brackets:
// [log=<file>] appends what was asked to the file, [wait=<file>] answers once the file is there, [say=<words>] is the
// answer, [fail] ends the request in an error, [cut] ends it at its length limit.

import { appendFileSync, existsSync } from "node:fs";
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
import { ScriptedProvider, TYPE } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, ScriptedProvider);
	self.contribute(ModelProviderCode, [{ kind: ScriptedProvider.name, load: async () => scripted() }]);
});

const textOf = ({ content }: Message) =>
	typeof content === "string" ? content : content.map((part) => (part.type === "text" ? part.text : "")).join("\n");

function scripted(): Provider {
	const faux = fauxProvider({ provider: TYPE });
	return {
		...faux.provider,
		streamSimple: (model, context, options) => {
			const first = context.messages[0];
			const system = first?.role === "system" ? textOf(first) : "";
			const ask = (events: () => AsyncIterable<AssistantMessageEvent>) => lazyStream(model, async () => events());
			const answer = (message: ReturnType<typeof fauxAssistantMessage>) => {
				faux.setResponses([message]);
				return faux.provider.streamSimple(model, context, options);
			};
			if (!system.startsWith("You name a chat")) return answer(fauxAssistantMessage("ok, done"));
			const content = textOf(context.messages.findLast(({ role }) => role === "user")!);
			// The newest: recent messages hold the words of several.
			const word = (name: string) => [...content.matchAll(new RegExp(`\\[${name}=([^\\]]*)\\]`, "g"))].at(-1)?.[1];
			return ask(async function* () {
				const log = word("log");
				const { reasoning = "off", sessionId } = options ?? {};
				if (log !== undefined)
					appendFileSync(log, `${JSON.stringify({ model: model.id, reasoning, sessionId, system, content })}\n`);
				const wait = word("wait");
				while (wait !== undefined && !existsSync(wait)) await new Promise((done) => setTimeout(done, 20));
				yield* answer(
					content.includes("[fail]")
						? fauxAssistantMessage("", { stopReason: "error", errorMessage: "500: scripted" })
						: fauxAssistantMessage(word("say") ?? '"A scripted title."', {
								stopReason: content.includes("[cut]") ? "length" : "stop",
							}),
				);
			});
		},
	};
}
