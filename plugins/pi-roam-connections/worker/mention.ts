// What the agent reads for a service named with `@`: how to reach that very account, or what is missing. It is asked of
// what this session's agents hold, so a mention shows them no account they couldn't use anyway.
import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { type Expanded, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { type App, AppMention } from "../app-mention.ts";
import { connectable, isOf, isSignedOut } from "../connectable.ts";
import { CONNECT_TOOL, nameOf } from "./connect.ts";
import { reachOf, type Source } from "./tools.ts";

/** How long an account may take that is only just being opened. */
const OPENS_MS = 4_000;
const NOT_HERE =
	"this account doesn't work in this chat: a person's own accounts need a chat only they can open, and the others belong to other places. Say so in one sentence, and use no other account instead unless the person says so";

type Shut = () => boolean;

/** `undefined`: not an account of this chat. */
export function told({ account, service }: App, sources: readonly Source[]): string | undefined {
	const all = sources.flatMap(({ connections }) => connections);
	const one = account === undefined ? undefined : all.find((each) => each.account === account);
	if (account !== undefined && !one) return undefined;
	const ask = (name: string) =>
		`call ${CONNECT_TOOL}({ service: ${JSON.stringify(name)} }) when you need it: the person gets a card.`;
	if (!one) {
		const known = connectable(service);
		if (!known) return "There is no such service here.";
		if (all.some((each) => isOf(known, each)))
			return "The person means this service. It has an account here: use its tools, by its rules.";
		return `The person means this service, but it isn't connected here: ${ask(known.name)}`;
	}
	if (isSignedOut(one)) return `The person means this account, but its sign-in ended: ${ask(nameOf(one))}`;
	const reach = one.status === "connected" ? reachOf(sources, one.account) : undefined;
	if (one.status !== "connected") return "The person means this account, but it can't be reached right now. Say so.";
	if (!reach) return "The person means this account, but its rules leave agents no tool. Say so.";
	return `The person means this account for this message: use ${reach.tools}__* with account ${JSON.stringify(reach.label)}, and no other account of ${reach.title} instead. This changes no rule: Pi may still ask before a call.`;
}

export function appExpander(self: FacetSelf, sources: () => readonly Source[], shut: Shut): void {
	mentionExpander(self, AppMention, {
		ids: ({ service }) => [["service", service]],
		available: (app) => ({ kind: told(app, sources()) === undefined ? "unavailable" : "readable" }),
		expand: async (app, _at, _budget, ctx): Promise<Expanded> => {
			const opens = () =>
				sources().some(({ connections }) =>
					connections.some((one) => one.account === app.account && one.status === "connecting"),
				);
			for (const end = Date.now() + OPENS_MS; opens() && Date.now() < end && !ctx.abortSignal?.aborted; )
				await new Promise((again) => setTimeout(again, 50));
			const text = told(app, sources());
			if (text === undefined)
				return {
					kind: "unavailable",
					reason: shut()
						? `${NOT_HERE}. mcp__edgardo_connections__private_chat shows them a button to make it private`
						: NOT_HERE,
				};
			return { kind: "expanded", attributes: [], content: [{ type: "text", text }] };
		},
	});
}
