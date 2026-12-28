// An agent asks for a service that isn't connected, or whose sign-in ended: a card for the person who asked it for
// something, who connects it there or doesn't. The agent names a service from a list and nothing else, sees nothing of
// the sign-in, and goes on once the account is there. What it may do then is what the account's rules say.
import {
	type Context,
	checkValue,
	type JsonObject,
	type JsonValue,
	type PersonId,
	type RequestId,
	SessionRequests,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	createMcpResultSchema,
	RequestSettled,
	raiseAsAgents,
	type ToolExecutionApi,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import type { CodeModeTool } from "@earendil-works/pi-roam/v1/worker/harness";
import type { AccountId } from "../activity.ts";
import { CONNECTABLE, connectable, isOf, isSignedOut } from "../connectable.ts";
import type { Connection } from "../contract.ts";
import { type ConnectAnswer, type ConnectInput, ConnectRequest } from "../requests.ts";
import { titleOf } from "../services.ts";
import { failed, reachOf, type Source, showPrivate, sleep } from "./tools.ts";

export const CONNECT_TOOL = "mcp__edgardo_connections__connect";
/** The most cards for one message of a person, however well they go. */
const MOST_CARDS = 3;
/** How long the tools of a new account may take to come. */
const COMES_MS = 20_000;

const all = (sources: readonly Source[]) => sources.flatMap(({ connections }) => connections);
export const nameOf = (one: Connection): string =>
	CONNECTABLE.find((service) => isOf(service, one))?.name ?? titleOf(one.service, one.added?.title);

/** What an agent can ask for here: services without an account, and those whose sign-in ended. */
export function wanting(sources: readonly Source[]) {
	const connections = all(sources);
	const fresh = CONNECTABLE.filter((service) => !connections.some((one) => isOf(service, one))).map(
		({ name }) => name,
	);
	// One that works beside it is enough.
	const ended = [...new Set(connections.filter(isSignedOut).map(nameOf))].filter(
		(name) => !connections.some((one) => one.status === "connected" && nameOf(one) === name),
	);
	return { fresh, ended };
}

/** What agents are told of it, on every turn. */
export function connectLines(sources: readonly Source[]): string {
	const { ended, fresh } = wanting(sources);
	return [
		...(fresh.length > 0 ? [`Not connected here: ${fresh.join(", ")}.`] : []),
		...(ended.length > 0 ? [`Connected, but signed out: ${ended.join(", ")}.`] : []),
		`If you need one of these for what the person asked and have no other tool for it, call ${CONNECT_TOOL}({ service }): they get a card to connect it, and the call waits. Never ask for keys or passwords yourself.`,
	].join(" ");
}

const said = (text: string) => ({
	output: [{ type: "text" as const, text }],
	structuredOutput: { content: [{ type: "text", text }] } as JsonValue,
});

/** What the call keeps while it waits for the person. */
type Waiting = { readonly request: RequestId; readonly service: string };

export function connectTool(sources: readonly Source[], now: () => readonly Source[]) {
	const { ended, fresh } = wanting(sources);
	const names = [...fresh, ...ended];
	if (names.length === 0) return [];
	const tool: CodeModeTool = {
		name: CONNECT_TOOL,
		namespace: { name: "mcp__edgardo_connections", description: "Connected services in this chat" },
		description:
			"Shows the person a card to connect a service, or to sign in to it again, and waits. They choose the account and who may use it, and sign in at the service itself; you see none of it. It gives you no right beyond the rules the account starts with. One card at a time, and only for what they just asked. If they don't want to, go on without it and don't ask again.",
		parameters: {
			type: "object",
			properties: { service: { type: "string", enum: names } },
			required: ["service"],
			additionalProperties: false,
		} as CodeModeTool["parameters"],
		structuredOutputSchema: createMcpResultSchema(undefined),
		execute: async (given, api, context) => {
			const waiting = api.checkpoint as unknown as Waiting | undefined;
			if (!waiting) return inTurn(() => ask(String((given as JsonObject).service), api, context));
			const settled = await api.readSignal(RequestSettled, waiting.request, context);
			if (settled?.kind !== "value") return sleep(waiting, waiting.request);
			const { result, status } = settled.value;
			if (status === "declined")
				return failed(
					`The person doesn't want to connect ${waiting.service} now. Go on without it, or say in one sentence what is missing. Don't ask again unless they bring it up.`,
				);
			if (status !== "resolved" || checkValue(ConnectRequest.answer, result) !== undefined)
				return failed(`Nobody connected ${waiting.service}. Say so and go on without it.`);
			return come(waiting.service, (result as ConnectAnswer).account, api, context);
		},
	};
	/** One after the other: two calls at once would both find that no card is there. */
	let last: Promise<unknown> = Promise.resolve();
	const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
		const mine = last.then(work);
		last = mine.catch(() => undefined);
		return mine;
	};

	async function ask(service: string, api: ToolExecutionApi, context: Context) {
		const connections = all(now());
		const mine = connections.filter((one) => nameOf(one) === service);
		const works = mine.find(({ status }) => status === "connected");
		if (works) return said(`${service} is connected already: ${use(works.account, now())}`);
		const signedOut = mine.find(isSignedOut);
		if (!signedOut && mine.length > 0)
			return failed(`${service} is connected but can't be reached right now. A new sign-in wouldn't help: say so.`);
		if (!signedOut && !connectable(service)) return failed(`You can't ask for ${service} here.`);

		const { person, requests } = await sinceAsked(api, context);
		if (!person)
			return failed(
				`No card was shown: the last message here isn't a person's. Say that ${service} isn't connected, and that it can be under Connections.`,
			);
		const cards = await chord(async (ctx) => {
			if (ctx.principal?.kind !== "worker") throw new Error("Only a session's worker asks");
			const history = await ctx.get(SessionRequests, { session: ctx.principal.session });
			const open = await history.page({ closed: false, limit: 100 }, ctx);
			const before = await Promise.all(
				requests.map((request) => history.read({ request }, ctx).catch(() => undefined)),
			);
			const ours = ({ type }: { readonly type: string }) => type === ConnectRequest.name;
			return { open: open.rows.some(ours), before: before.flatMap((one) => (one && ours(one) ? [one] : [])) };
		}, context);
		if (cards.open) return failed("A card to connect a service is open in this chat already. Wait for the person.");
		if (cards.before.some(({ status }) => status !== "resolved") || cards.before.length >= MOST_CARDS)
			return failed(
				"No card was shown: the person had one since their last message and didn't want it, or had several. Go on without it. They can connect services under Connections, or ask you again.",
			);

		const input: ConnectInput = { service, ...(signedOut ? { account: signedOut.account } : {}) };
		const raising = withRequestInvocation(
			{ conversationId: api.conversationId, callId: api.callId, taskId: api.taskId },
			context,
		);
		const { request } = await raiseAsAgents(ConnectRequest, { input, why: "", to: [person] }, raising);
		return sleep({ request, service } satisfies Waiting, request);
	}

	/** The account a person just connected, once its tools are here. */
	async function come(service: string, account: AccountId, api: ToolExecutionApi, context: Context) {
		for (const end = Date.now() + COMES_MS; Date.now() < end; ) {
			const found = all(now()).find((one) => one.account === account);
			if (found?.status === "connected")
				return said(
					`${service} is connected: ${use(account, now())} Its tools are there from your next script on.`,
				);
			if (found?.status === "failed" || context.abortSignal?.aborted) break;
			await new Promise((again) => setTimeout(again, 100));
		}
		if (all(now()).some((one) => one.account === account))
			return failed(`${service} is connected, but it can't be reached right now. Say so.`);
		// Their own account, and others can open this chat; or one shared with another place.
		await showPrivate(api, context);
		return failed(
			`The person connected ${service}, but that account doesn't work in this chat: their own accounts need a chat only they can open. They see a button to make this one private. Say so in one sentence.`,
		);
	}
	return [tool];
}

const use = (account: AccountId, sources: readonly Source[]): string => {
	const reach = reachOf(sources, account);
	return reach
		? `use ${reach.tools}__* with account ${JSON.stringify(reach.label)}. Its rules hold: Pi may ask the person before a call.`
		: "but a person set all of its tools to Never.";
};

/** Where Pi keeps a question in the conversation (`docs/target-api.md`, section 13). */
const ASKED_ENTRY = "pi.things.request";
const PAGE = 100;
/** How far back a person's message is looked for, in pages. */
const PAGES = 20;

/**
 * The person whose message the agent works on, `undefined` when an agent, an automation or a plugin wrote last, and the
 * questions this conversation asked since.
 */
export async function sinceAsked(
	api: Pick<ToolExecutionApi, "commit" | "conversationId">,
	context: Context,
): Promise<{ readonly person: PersonId | undefined; readonly requests: RequestId[] }> {
	return api.commit(async (tx) => {
		const requests: RequestId[] = [];
		let at: Parameters<typeof tx.scanEntries>[2];
		for (let page = 0; page < PAGES; page++) {
			const { items, next } = await tx.scanEntries(
				{ conversationId: api.conversationId, order: "descending" },
				PAGE,
				at,
			);
			for (const entry of items) {
				if (entry.kind === ASKED_ENTRY) {
					const { request } = (entry.data ?? {}) as { request?: unknown };
					if (typeof request === "string") requests.push(request as RequestId);
				}
				const author = inputAuthor(entry);
				// A subagent's report, or a word between this session's own agents.
				if (author === undefined || author.kind === "subagent" || author.kind === "conversation") continue;
				return { person: author.kind === "person" ? author.person : undefined, requests };
			}
			if (next === undefined) break;
			at = next;
		}
		return { person: undefined, requests };
	}, context);
}
