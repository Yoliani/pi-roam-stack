// The captain's tools over its crew, each a call of the crew thing's method, which the server decides; and the tool that
// makes a captain, for any session's agent.

import {
	agentTool,
	arr,
	bool,
	type Ctx,
	described,
	obj,
	opt,
	type PiRoamPrincipal,
	SessionId,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { ControlAnswer } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeWorkspaceAsAgents,
	type SessionObjects,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { About, Captain, type CrewId, CrewKind, Limit, Member, Message, Purpose, Role } from "./contract.ts";
import { choiceOf, PLACE } from "./place.ts";
import { crewTool } from "./texts.ts";

const Name = str({ min: 1, max: 200 });

/** Where a crew session's id comes from, as the tools' descriptions say it. */
const SESSION_FROM = `\`session\` from ${crewTool("start")} or ${crewTool("list")}`;

/** The captain's tools over crew thing `crew`, in session `here` whose agent thing is `agent`. */
export function crewTools(crew: CrewId, here: SessionObjects["here"], agent: SessionObjects["agent"]) {
	const work = (ctx: Ctx<PiRoamPrincipal>) => getThingWith(CrewKind, crew, "work", ctx);
	return [
		defineTool({
			name: crewTool("start"),
			description:
				"Starts a crew session on `brief`, its first message: everything it needs to know. Without " +
				"`machine` and `folder` it works at your crew's default place (your place's Session defaults, which may differ " +
				"from where you work now); `folder` alone is on the machine you work on now. Its answers come to you by " +
				"themselves. Refused while as many of your crew work as your limit allows. After a start that was " +
				`interrupted, look in ${crewTool("list")} before you start it again. Answers \`{ session }\`.`,
			parameters: obj({
				name: Name,
				brief: Message,
				role: opt(described(Role, "`verifier`: it checks another's work and changes nothing; left out: none.")),
				...PLACE,
				model: opt(
					described(
						ModelChoice,
						`Its model: \`provider\` and \`model\` of a row of ${agentTool(ModelProvider.name, "models")}, and a ` +
							"`thinking` level; left out: your crew's default.",
					),
				),
			}),
			structuredOutputSchema: obj({ session: SessionId }),
			scope: "main",
			execute: async ({ name, brief, role, model, ...place }, _api, context) =>
				answered(
					await chord(async (ctx) => {
						const at = here.info.value.workspace;
						const location = await choiceOf(place, at, agent.location.value?.machine, ctx);
						return (await work(ctx)).start(
							{
								name,
								brief,
								...(role === undefined ? {} : { role }),
								...(location === undefined ? {} : { location }),
								...(model === undefined ? {} : { model }),
							},
							ctx,
						);
					}, context),
				),
		}),
		defineTool({
			name: crewTool("send"),
			description: `Messages a crew session (${SESSION_FROM}): once its run ended, or with \`steer: true\` at its next step.`,
			parameters: obj({ session: SessionId, message: Message, steer: opt(bool()) }),
			structuredOutputSchema: obj({}),
			scope: "main",
			execute: async ({ session, message, steer = false }, api, context) => {
				const args = { session, message, steer, call: `send-${api.taskId}` };
				await chord(async (ctx) => (await work(ctx)).send(args, ctx), context);
				return answered({});
			},
		}),
		defineTool({
			name: crewTool("read"),
			description: `A crew session's newest final answers (${SESSION_FROM}), without waking it: \`{ state, answers }\`.`,
			parameters: obj({ session: SessionId }),
			structuredOutputSchema: ControlAnswer,
			scope: "main",
			replay: "safe",
			execute: async ({ session }, _api, context) =>
				answered(await chord(async (ctx) => (await work(ctx)).answers({ session }, ctx), context)),
		}),
		defineTool({
			name: crewTool("stop"),
			description: `Stops a crew session's run (${SESSION_FROM}). Answers \`{ stopped }\`: false when nothing ran.`,
			parameters: obj({ session: SessionId }),
			structuredOutputSchema: obj({ stopped: bool() }),
			scope: "main",
			execute: async ({ session }, _api, context) =>
				answered(await chord(async (ctx) => (await work(ctx)).stop({ session }, ctx), context)),
		}),
		defineTool({
			name: crewTool("archive"),
			description: `Archives a crew session whose work is done (${SESSION_FROM}): it leaves the lists until a person restores it.`,
			parameters: obj({ session: SessionId }),
			structuredOutputSchema: obj({}),
			scope: "main",
			execute: async ({ session }, _api, context) => {
				await chord(async (ctx) => (await work(ctx)).archive({ session }, ctx), context);
				return answered({});
			},
		}),
		defineTool({
			name: crewTool("list"),
			description:
				"Your crew, the newest activity first, and how many may work at once: " +
				"`{ limit, crew: [{ session, name, state, lastActiveAt, role? }] }`.",
			parameters: obj({}),
			structuredOutputSchema: obj({ limit: Limit, crew: arr(Member) }),
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered(await chord(async (ctx) => (await work(ctx)).list({}, ctx), context)),
		}),
		defineTool({
			name: crewTool("describe"),
			description: "Sets the line people see for you: what you are for, in a few words.",
			parameters: obj({ about: About }),
			structuredOutputSchema: obj({}),
			scope: "main",
			execute: async ({ about }, _api, context) => {
				await chord(async (ctx) => (await work(ctx)).describe({ about }, ctx), context);
				return answered({});
			},
		}),
	];
}

/** `make`: a captain right below a place. */
export function makeCaptain(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a captain right below a place (${WORKSPACE_FROM}): a long-lived agent with a chat and a crew of sessions. ` +
			"It works on `machine` in `folder`; with neither, where new sessions at that place do. With `purpose` it starts " +
			"at once; without, it waits for a person's message. Needs Editor at the place " +
			`(${agentTool(Workspace.name, "ask-elevation")} asks for it). Answers \`{ workspace }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: WorkspaceId,
			name: Name,
			purpose: opt(Purpose),
			...PLACE,
			model: opt(ModelChoice),
			private: opt(described(bool(), "true: people from above don't see it (needs Admin at the place).")),
		}),
		structuredOutputSchema: obj({ workspace: WorkspaceId }),
		execute: async ({ workspace, name, machine, folder, ...input }, _api, context) =>
			answered({
				workspace: await chord(async (ctx) => {
					const place = {
						...(machine === undefined ? {} : { machine }),
						...(folder === undefined ? {} : { folder }),
					};
					const location = await choiceOf(place, here.info.value.workspace, undefined, ctx);
					const asked = location === undefined ? input : { ...input, location };
					return makeWorkspaceAsAgents(here, workspace, Captain, { name, input: asked }, ctx);
				}, context),
			}),
	});
}
