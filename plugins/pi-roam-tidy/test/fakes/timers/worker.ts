// A tool that has its session woken later by a stored sleep, as a captain's reminder does.
import { defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { defineExtension, defineTask } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";

const Later = defineTask<{ at: number }, { phase: "wait" }, null>({
	name: "edgardo.automations.later",
	version: 1,
	initial: () => ({ phase: "wait" }),
	phases: {
		wait: (task, runtime, context) => runtime.sleepUntil(task.input.at, { phase: "wait" }, context),
	},
	abort: (_task, runtime, context) =>
		runtime.commit(async () => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

const remind = defineTool({
	name: "remind_later",
	description: "Wakes this session tomorrow.",
	parameters: obj({}),
	structuredOutputSchema: obj({}),
	direct: true,
	execute: async (_args, api, context) => {
		await api.commit(async (tx) => {
			await tx.createTask(
				Later,
				{ at: Date.now() + 86_400_000 },
				{ ownership: { kind: "conversation" }, conversationId: api.conversationId, background: true },
			);
		}, context);
		return answered({});
	},
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({ name: "edgardo.automations.later", tools: [remind], tasks: [Later] }),
	]);
});
