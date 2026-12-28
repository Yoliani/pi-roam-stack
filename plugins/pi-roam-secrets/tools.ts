// The agents' tools: which keys there are, asking the owner for one, and running a command with some. None answers a
// value: a command's output comes back with the values hidden, from the server.

import {
	agentTool,
	arr,
	bool,
	type Context,
	described,
	forbidden,
	int,
	invalid,
	obj,
	oneOf,
	opt,
	SessionRequestReceipt,
	str,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { KeyName, KeyRequest, SecretsToolsKind } from "./contract.ts";
import { AgentKey, AgentKeys, COMMAND_MAX, Ran, TIMEOUT_DEFAULT, TIMEOUT_MAX } from "./own.ts";
import { ABOUT_MAX, wrongName } from "./rules.ts";

const LIST = agentTool(SecretsToolsKind.name, "list");
const REQUEST = agentTool(SecretsToolsKind.name, "request");
export const RUN_TOOL = agentTool(SecretsToolsKind.name, "run");

/** The namespace's line in every request: what makes an agent look here instead of asking for a key in the chat. */
export const DESCRIPTION =
	"The owner's API keys, tokens and passwords: run a command with one, or ask the owner for a missing one (request_secret).";

export const INSTRUCTIONS =
	"Never ask for a key in the conversation, and never print, encode, save or send a value anywhere but to the service " +
	`it is for. ${LIST} says which keys there are, ${RUN_TOOL} runs a command with them, ${REQUEST} asks the owner for one.`;

/** Where a conversation works now; none when it works nowhere. */
export type LocationOf = (conversation: ConversationKey, context: Context) => Promise<Location | undefined>;

type Api = { readonly conversationId: Parameters<typeof conversationKey>[0] };

/** Whether the agents may run commands here: a person can switch the shell off for them, and this is one. */
export type ShellOn = (context: Context) => Promise<boolean>;

export function secretsTools(locationOf: LocationOf, shellOn: ShellOn) {
	const placeOf = async (api: Api, context: Context): Promise<Location> => {
		const at = await locationOf(conversationKey(api.conversationId), context);
		if (at === undefined)
			throw invalid("args", "secrets: keys are used in commands, and you have no machine to run them on");
		return at;
	};
	const look = ({ machine }: Location, context: Context) =>
		chord(async (ctx) => (await ctx.get(AgentKeys, {})).look({ machine }, ctx), context);
	return [
		defineTool({
			name: LIST,
			description:
				"Lists the owner's keys (API keys, tokens, passwords) you may use here: names and what each is for, never a " +
				"value. `ready: false`: not allowed on the machine you work on; ask for it with the request tool. One with " +
				"`gives` is a login for a website: a command that names it gets those variables, its user name, password and " +
				"address, instead of one of its own name.",
			parameters: obj({}),
			structuredOutputSchema: obj({ keys: arr(AgentKey) }),
			replay: "safe",
			execute: async (_args, api, context) => {
				const { keys } = await look(await placeOf(api, context), context);
				return answered({ keys: [...keys] });
			},
		}),
		defineTool({
			name: REQUEST,
			description:
				"Asks the owner for one key (request_secret) with a card in this conversation and their Inbox, where they save " +
				"it without you seeing it. Returns at once; end your turn if you can't go on without it: their answer comes to " +
				"this conversation. When it says resolved, run your command. A key that is `ready` isn't asked for again " +
				"(`exists`), unless its value stopped working: then `replace: true`.",
			parameters: obj({
				name: described(
					KeyName,
					"Its name as an environment variable, by the service's own convention, such as REPLICATE_API_TOKEN.",
				),
				why: described(
					str({ min: 1, max: ABOUT_MAX }),
					"What the key is for, in one short plain sentence the owner reads. It is kept as the key's description.",
				),
				url: opt(described(str({ max: 500 }), "The https address of the page where the owner gets it.")),
				replace: opt(described(bool(), "Ask for a new value because the present one stopped working.")),
			}),
			structuredOutputSchema: obj({
				status: oneOf("asked", "exists"),
				request: opt(SessionRequestReceipt),
			}),
			execute: async ({ name, why, url, replace = false }, api, context) => {
				if (wrongName(name) !== undefined)
					throw invalid(
						"args",
						`secrets: ${name} is a name the system uses; choose the service's own name for its key`,
					);
				const at = await placeOf(api, context);
				const { keys, owner, away } = await look(at, context);
				const there = keys.find((key) => key.name === name);
				if (there?.ready === true && !replace) return answered({ status: "exists" as const });
				if (there?.gives !== undefined)
					throw invalid(
						"args",
						`secrets: ${name} is a login, which has no card. Tell the owner what you need: they can change it, or ` +
							"allow it on this machine, on its page in Secrets",
					);
				const input = {
					name,
					replaces: there !== undefined && replace,
					...(url === undefined ? {} : { url }),
					...(away ? { machine: at.machine } : {}),
				};
				const request = await raiseAsAgents(KeyRequest, { input, why, to: [owner] }, context);
				return answered({ status: "asked" as const, request });
			},
		}),
		defineTool({
			name: RUN_TOOL,
			description:
				'Runs a shell command with keys in its environment, where your shell tool runs: `keys: ["NAME"]` gives it ' +
				"$NAME, and a login the variables the list tool names. Values show as [hidden NAME] in the output. Use it only for the commands that need a key. Hand a key " +
				"over on standard input or by the environment, not as a program's argument, which other users of the machine can " +
				"see: `printf 'Authorization: Bearer %s' \"$NAME\" | curl -sS -H @- https://api.example.com/me`. Never write a " +
				"value to a file or leave a program running with it. The command gets no input and answers once it ended.",
			parameters: obj({
				command: described(str({ min: 1, max: COMMAND_MAX }), "The command, for bash."),
				keys: described(arr(KeyName, { min: 1, max: 20 }), "The names of the keys it needs, and no others."),
				timeout: opt(
					described(
						int({ min: 1, max: TIMEOUT_MAX }),
						`The most seconds it may take; ${TIMEOUT_DEFAULT} when left out.`,
					),
				),
			}),
			structuredOutputSchema: Ran,
			execute: async ({ command, keys, timeout = TIMEOUT_DEFAULT }, api, context) => {
				if (!(await shellOn(context)))
					throw forbidden("secrets: running commands is switched off here, with a key too");
				const at = await placeOf(api, context);
				return answered(
					await chord(
						async (ctx) =>
							(await ctx.get(AgentKeys, {})).run(
								{ at: { machine: at.machine, folder: at.folder }, command, keys, timeout },
								ctx,
							),
						context,
					),
				);
			},
		}),
	];
}
