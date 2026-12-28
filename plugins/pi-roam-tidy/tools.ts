// The agents' tools: what looks finished, and a proposal a person decides about. Pi has a tool that archives one
// session an agent has the right to (`pi__things__workspace__archive`); these don't repeat it.

import {
	agentTool,
	arr,
	bool,
	described,
	int,
	type JsonValue,
	obj,
	opt,
	SessionId,
	SessionRequestReceipt,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { TidyTools } from "./contract.ts";
import { AgentRow, AgentTidy, DAYS_MAX, PROPOSED_MAX } from "./own.ts";
import { Proposal } from "./proposal.ts";

const toolName = (verb: string) => agentTool(TidyTools.name, verb);

export const DESCRIPTION =
	"Tidy: which sessions look finished, and proposing a list of them to a person to archive. An archived session leaves the lists, keeps everything and can be restored.";

export const TOOLS = [
	defineTool({
		name: toolName("list"),
		description:
			"The sessions you can see that nothing was new in for `idleDays` days, the one longest at rest first, at most " +
			"100. `why` says what speaks against archiving one: working, crew (a captain's), failed, open (on somebody's " +
			"page), wakes (something is to wake it), terminal, handed (another coding agent works in it), question (its " +
			"last answer asks something), unsure. Empty: nothing the server knows of; a person's card also says what they " +
			"pinned, kept, snoozed or haven't read, and each is looked at once more before it is archived.",
		parameters: obj({
			place: opt(
				described(
					WorkspaceId,
					`Only those below this project or place: \`workspace\` of a row of ${agentTool(Workspace.name, "workspaces")}. Left out: all.`,
				),
			),
			idleDays: opt(described(int({ min: 0, max: DAYS_MAX }), "Left out: 1.")),
		}),
		structuredOutputSchema: obj({ sessions: arr(AgentRow), more: bool() }),
		scope: "main",
		replay: "safe",
		execute: async ({ place, idleDays }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await ctx.get(AgentTidy, {})).list({ place: place ?? null, idleDays: idleDays ?? 1 }, ctx),
					context,
				),
			),
	}),
	defineTool({
		name: toolName("propose"),
		description:
			`Asks a person to archive up to ${PROPOSED_MAX} sessions, from ${toolName("list")}. They see each with what speaks ` +
			"against it, choose, and archive those with their own rights; nothing is archived before. Propose only when " +
			"asked to tidy up, all in one call. Answers a receipt at once: end your turn, you are told how many were " +
			"archived and how many stayed.",
		parameters: obj({
			sessions: arr(SessionId, { min: 1, max: PROPOSED_MAX }),
			why: described(str({ min: 1, max: 400 }), "Why these, in a sentence, for the person."),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		scope: "main",
		execute: async ({ sessions, why }, _api, context) => {
			const each = [...new Set(sessions)];
			await chord(async (ctx) => (await ctx.get(AgentTidy, {})).check({ sessions: each }, ctx), context);
			// Cast: ids, so all of it is JSON.
			const input = { sessions: each } as { sessions: SessionId[] } & JsonValue;
			return answered(await raiseAsAgents(Proposal, { input, why }, context));
		},
	}),
];
