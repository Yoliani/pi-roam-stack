// Added services, through Pi's own MCP client: what signing in takes, their tools, and calls that wait while a service
// asks a person something.
import { createHash } from "node:crypto";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import {
	createMcpAuthProvider,
	McpAuthRequiredError,
	McpClient,
	McpError,
	McpHttpError,
	McpOAuthAuthorizationRequiredError,
	type McpOAuthServerStore,
	parseWwwAuthenticate,
	StreamableHttpTransport,
} from "@earendil-works/pi-roam/v1/server";
import type { CallId } from "../activity.ts";
import { type Added, BEARER, type Found, hostOf, isKeyHeader, type Offer, type SignIn } from "../added.ts";
import type { OwnApp } from "../client.ts";
import type { CallArgs, ServiceRound, ServiceTool } from "../contract.ts";
import { isRecord } from "../json.ts";
import { readQuestion } from "../question.ts";
import { isBuiltIn, nameOf, plain } from "./directory.ts";
import { NotReached, publicFetch, publicUrl } from "./net.ts";
import { PI_CLIENT, settingsOf } from "./oauth.ts";
import { AppGone } from "./own-app.ts";
import type { Pack } from "./packs.ts";
import { baseOf, Refused, type Rest, restTools, sendRest, whoIs } from "./rest.ts";

const MOST_TOOLS = 300;
const MOST_ABOUT = 5000;
const MOST_SCHEMA = 60_000;
const REQUEST_MS = 60_000;
/** How long a call runs while nobody is asked anything, and how long at all. */
const ROUND_MS = 120_000;
const CALL_MS = 15 * 60_000;

/** What opens a service: nothing, a key, or what signing in gave. */
export type Opens =
	| { readonly key: string }
	| { readonly store: McpOAuthServerStore; readonly app?: OwnApp | undefined; readonly sends?: boolean }
	/** The token to send now, renewed if need be. */
	| { readonly bearer: () => Promise<string>; readonly sends?: boolean }
	| undefined;

/** The service wants a sign-in, or another one. */
export class Closed extends Error {}
/** The sign-in is good, but not for this: what the service says is missing. */
export class NotGranted extends Closed {}
/** What the service says of the tool isn't what the rule and the person's yes were for. */
export class ToolChanged extends Error {}

const authOf = (
	url: string,
	{ app, store }: Extract<Opens, { store: unknown }>,
	onChallenge: (challenge: { readonly error?: string; readonly scope?: string }) => void = () => {},
) =>
	createMcpAuthProvider({
		serverUrl: url,
		store,
		...PI_CLIENT,
		settings: () => settingsOf(app),
		onChallenge,
		fetch: publicFetch,
	});

async function connected<T>(
	{ header, url }: Pick<Added, "header" | "url">,
	opens: Opens,
	work: (client: McpClient) => Promise<T>,
): Promise<T> {
	const client = new McpClient({
		name: "Pi",
		version: "0.1.0",
		requestTimeoutMs: REQUEST_MS,
		connectTimeoutMs: 30_000,
		capabilities: { elicitation: { form: {} } },
	});
	let wanted: string | undefined;
	const transport = new StreamableHttpTransport({
		url,
		fetch: publicFetch,
		openGetStream: false,
		...(opens && "key" in opens ? { headers: { [header.name]: `${header.before}${opens.key}` } } : {}),
		...(opens && "store" in opens
			? {
					authProvider: authOf(url, opens, ({ error, scope }) => {
						if (error === "insufficient_scope") wanted = scope ?? "";
					}),
				}
			: {}),
	});
	try {
		await client.connect(transport);
		return await work(client);
	} catch (error) {
		if (wanted !== undefined && error instanceof McpOAuthAuthorizationRequiredError && opens && "store" in opens) {
			// The service names what it has allowed too.
			const has = new Set((await opens.store.load())?.tokens?.scope?.split(" "));
			const missing = wanted.split(/\s+/).filter((scope) => /^[\w.:/-]{1,100}$/.test(scope) && !has.has(scope));
			throw new NotGranted(missing.slice(0, 10).join(", "));
		}
		throw error instanceof McpAuthRequiredError || error instanceof McpOAuthAuthorizationRequiredError
			? new Closed()
			: error;
	} finally {
		await client.close().catch(() => undefined);
	}
}

/** The service's own words for what went wrong, `""` for anything else. */
export const wordsOf = (error: unknown): string => (error instanceof McpError ? plain(error.message, 300) : "");

function toolOf(tool: Awaited<ReturnType<McpClient["listTools"]>>[number]): ServiceTool | undefined {
	const { annotations, description = "", inputSchema, name } = tool;
	const title = plain(tool.title ?? annotations?.title, 200);
	const schema = JSON.stringify(inputSchema ?? {});
	if (!/^[\w./:-]{1,128}$/.test(name) || name === "__proto__" || !isRecord(inputSchema) || schema.length > MOST_SCHEMA)
		return undefined;
	return {
		name,
		...(title ? { title } : {}),
		description: description.slice(0, MOST_ABOUT),
		inputSchema: inputSchema as Record<string, JsonValue>,
		reads: annotations?.readOnlyHint === true && annotations.destructiveHint !== true,
		mark: createHash("sha256")
			.update(JSON.stringify([name, tool.title ?? "", description, inputSchema, annotations ?? {}]))
			.digest("base64url"),
	};
}
async function toolsOf(client: McpClient, signal?: AbortSignal): Promise<ServiceTool[]> {
	if (!client.serverCapabilities?.tools) return [];
	const seen = new Set<string>();
	return (await client.listTools(signal ? { signal } : {})).slice(0, MOST_TOOLS).flatMap((one) => {
		const tool = toolOf(one);
		if (!tool || seen.has(tool.name)) return [];
		seen.add(tool.name);
		return [tool];
	});
}
/** What goes in the header of a pack's own action: the sign-in's token, or the key of a server it goes with. */
async function keyOf({ url }: Pick<Added, "url">, opens: Opens): Promise<string> {
	if (!opens) return "";
	if ("key" in opens) return opens.key;
	if ("bearer" in opens) return opens.bearer();
	return (await authOf(url, opens).token()) ?? "";
}
/** One of a pack's own actions, sent by Pi itself. */
async function callRest(
	rest: Rest,
	added: Added,
	opens: Opens,
	tool: string,
	args: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	return orClosed(async () => sendRest(rest, added, await keyOf(added, opens), tool, args, signal));
}
async function orClosed<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work();
	} catch (error) {
		throw error instanceof Refused || error instanceof AppGone || error instanceof McpOAuthAuthorizationRequiredError
			? new Closed()
			: error;
	}
}
/** A service's tools: its server's, and the actions its pack has for it. An action takes the place of a tool of its name. */
export async function listAdded(
	added: Added,
	opens: Opens,
	rest: Rest | undefined,
	signal?: AbortSignal,
): Promise<ServiceTool[]> {
	const own = rest ? restTools(rest) : [];
	if (added.pack === undefined)
		return withOwn(own, await connected(added, opens, (client) => toolsOf(client, signal)));
	if (!rest) throw new Error("connections: its pack isn't there");
	if (rest.server.me) await orClosed(async () => whoIs(rest, added, await keyOf(added, opens), signal));
	return own;
}
const withOwn = (own: readonly ServiceTool[], tools: readonly ServiceTool[]): ServiceTool[] => [
	...own,
	...tools.filter(({ name }) => !own.some((one) => one.name === name)),
];

/** How one gets in at a service used through a pack's actions. */
export const entryOf = ({ app }: Pack): Pick<Added, "header" | "signIn"> => ({
	signIn: app ? "app" : "none",
	header: BEARER,
});

/** A service used through a pack's actions: whether something answers at its address, asked without a sign-in. */
export async function lookAtRest(pack: Pack, rest: Rest, context?: AbortSignal): Promise<Offer> {
	const { name, title } = pack;
	const limit = AbortSignal.timeout(20_000);
	const signal = context ? AbortSignal.any([context, limit]) : limit;
	const url = baseOf(rest);
	const added = { service: idOf(url), title, url, from: "", ...entryOf(pack), pack: name };
	try {
		await (await publicFetch(url, { headers: { accept: "application/json" }, signal })).body?.cancel();
		return { added, unfit: "" };
	} catch (error) {
		const unfit = unfitOf(error);
		return { added, unfit: unfit === "notMcp" ? "notReached" : unfit };
	}
}

/** The same address, the same service: adding one twice changes nothing. */
export const idOf = (url: string): string => `added-${createHash("sha256").update(url).digest("hex").slice(0, 16)}`;

/** The documents that may say who signs people in for `url`. */
const near = (url: URL, name: string): string[] => {
	const path = url.pathname.replace(/\/$/, "");
	return [...new Set([`${url.origin}/.well-known/${name}${path}`, `${url.origin}/.well-known/${name}`])];
};
async function document(urls: readonly string[], signal: AbortSignal): Promise<Record<string, unknown> | undefined> {
	for (const url of urls)
		try {
			const response = await publicFetch(url, { headers: { accept: "application/json" }, signal });
			const body: unknown = response.ok ? await response.json() : await response.body?.cancel();
			if (isRecord(body)) return body;
		} catch {
			// The next one may be there.
		}
	return undefined;
}

/** The sign-in server's own page about itself. */
const aboutSignIn = (at: URL, signal: AbortSignal) =>
	document(
		[
			...near(at, "oauth-authorization-server"),
			...near(at, "openid-configuration"),
			`${at.href.replace(/\/$/, "")}/.well-known/openid-configuration`,
		],
		signal,
	);
/** Where people sign in for `url`, as it says itself. */
const namedIn = (resource: Record<string, unknown> | undefined): URL | null =>
	Array.isArray(resource?.authorization_servers) ? URL.parse(String(resource.authorization_servers[0])) : null;

/** Those of `scopes` the service still has: asking for one it dropped would end the sign-in before it starts. */
export async function offeredOf(
	url: string,
	scopes: readonly string[],
	signal: AbortSignal,
): Promise<readonly string[] | undefined> {
	const at = new URL(url);
	const named = namedIn(await document(near(at, "oauth-protected-resource"), signal));
	const has = (await aboutSignIn(named ?? new URL(at.origin), signal))?.scopes_supported;
	if (!Array.isArray(has)) return scopes;
	const offered = scopes.filter((scope) => has.includes(scope));
	return offered.length > 0 ? offered : undefined;
}

/** Whether Pi can sign in there by itself: `oauth`, only with an app of one's own, or not this way at all. `ownApp`: it doesn't say where. */
async function signInAt(
	url: URL,
	challenge: string | null,
	signal: AbortSignal,
): Promise<"oauth" | "app" | "ownApp" | undefined> {
	const said = challenge ? parseWwwAuthenticate(challenge) : undefined;
	const resource = await document(
		[...(said?.resourceMetadataUrl ? [said.resourceMetadataUrl.href] : []), ...near(url, "oauth-protected-resource")],
		signal,
	);
	const named = namedIn(resource);
	const server = await aboutSignIn(named ?? new URL(url.origin), signal);
	if (typeof server?.authorization_endpoint !== "string") return named ? "ownApp" : undefined;
	return typeof server.registration_endpoint === "string" || server.client_id_metadata_document_supported === true
		? "oauth"
		: "app";
}

/** Asks the server itself, without any sign-in, what adding it takes. */
export async function lookAt(text: string, found: Found | undefined, context?: AbortSignal): Promise<Offer> {
	const limit = AbortSignal.timeout(45_000);
	const signal = context ? AbortSignal.any([context, limit]) : limit;
	const offer = (url: string, unfit: Offer["unfit"], signIn: SignIn = "none", title = ""): Offer => ({
		added: {
			service: idOf(url),
			title: title || found?.name || hostOf(url) || "?",
			url: url || "?",
			from: found?.domain ?? "",
			signIn,
			header: found && isKeyHeader(found.header) ? found.header : BEARER,
		},
		unfit,
	});
	let url: URL;
	try {
		url = publicUrl(/^[a-z][a-z0-9+.-]*:/i.test(text.trim()) ? text : `https://${text.trim()}`);
	} catch (error) {
		return offer(text.trim().slice(0, 2000), error instanceof NotReached ? error.unfit : "wrongAddress");
	}
	const { href } = url;
	if (isBuiltIn(href)) return offer(href, "builtIn");
	const listed = found ? nameOf(found.domain, href, signal) : Promise.resolve("");
	try {
		const own = await connected({ url: href, header: BEARER }, undefined, async (client) => {
			await toolsOf(client, signal);
			return plain(client.serverInfo?.title ?? client.serverInfo?.name, 80);
		});
		return offer(href, "", "none", (await listed) || own);
	} catch (error) {
		if (!(error instanceof Closed)) return offer(href, unfitOf(error), "none", await listed);
	}
	const challenge = await publicFetch(href, {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
		signal,
	}).then(
		async (response) => {
			await response.body?.cancel();
			return response.headers.get("www-authenticate");
		},
		() => null,
	);
	const way = await signInAt(url, challenge, signal);
	const title = await listed;
	if (way === "oauth") return offer(href, "", "oauth", title);
	if (found?.keyed || way === undefined) return offer(href, "", "key", title);
	return way === "app" ? offer(href, "", "app", title) : offer(href, "ownApp", "none", title);
}

function unfitOf(error: unknown): Offer["unfit"] {
	for (let at: unknown = error; at instanceof Error; at = at.cause) if (at instanceof NotReached) return at.unfit;
	return error instanceof McpHttpError || error instanceof McpError || error instanceof SyntaxError
		? "notMcp"
		: "notReached";
}

interface Held {
	/** What the service asks now, each with the way to answer it. */
	readonly asked: Map<string, { readonly params: unknown; answer(given: Record<string, unknown>): void }>;
	wake: PromiseWithResolvers<void>;
	readonly result: Promise<Record<string, unknown>>;
	stop(): void;
}

/**
 * Calls of added services. A service may ask a person while its call is out: the call stays open here until the answer
 * comes with the same `line`. It lives in memory: after a restart the agent has to call again.
 */
export class AddedCalls {
	readonly #held = new Map<CallId, Held>();

	async send(
		line: CallId,
		added: Added,
		opens: Opens,
		{ answers, arguments: args, tool }: Pick<CallArgs, "answers" | "arguments" | "tool">,
		/** The tool as it was decided on, and what the list as it is now comes to under the service's pack. */
		{
			mark,
			listed,
			rest,
		}: {
			readonly mark: string;
			readonly rest?: Rest | undefined;
			listed(tools: ServiceTool[]): readonly ServiceTool[];
		},
		signal?: AbortSignal,
	): Promise<ServiceRound> {
		if (rest && (added.pack !== undefined || Object.hasOwn(rest.actions, tool))) {
			if (mark === "" || listed(restTools(rest)).find(({ name }) => name === tool)?.mark !== mark)
				throw new ToolChanged();
			return { kind: "complete", result: await callRest(rest, added, opens, tool, args, signal) };
		}
		// The server doesn't know the pack's own actions: without them the list would lose them.
		const own = rest ? restTools(rest) : [];
		let held = this.#held.get(line);
		if (answers) {
			if (!held) throw new Error("The service no longer waits for this answer. Call the tool again.");
			const { asked } = held;
			for (const [key, given] of Object.entries(answers.inputResponses)) asked.get(key)?.answer(given);
		} else held = this.#start(line, added, opens, tool, args, mark, (tools) => listed(withOwn(own, tools)));
		return this.#round(line, held as Held, signal);
	}

	/** Nobody answers any more. */
	drop(line: CallId): void {
		this.#held.get(line)?.stop();
	}
	stop(): void {
		for (const held of this.#held.values()) held.stop();
	}

	#start(
		line: CallId,
		added: Added,
		opens: Opens,
		tool: string,
		args: Record<string, unknown>,
		mark: string,
		listed: (tools: ServiceTool[]) => readonly ServiceTool[],
	): Held {
		const over = new AbortController();
		const asked: Held["asked"] = new Map();
		let count = 0;
		const result = connected(added, opens, async (client) => {
			const tools = listed(await toolsOf(client, over.signal));
			if (mark === "" || tools.find(({ name }) => name === tool)?.mark !== mark) throw new ToolChanged();
			client.setRequestHandler("elicitation/create", (params) => {
				try {
					readQuestion(params);
				} catch {
					// Nobody is asked half a question.
					return { action: "cancel" };
				}
				const key = `question-${++count}`;
				const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>();
				asked.set(key, {
					params,
					answer: (given) => {
						asked.delete(key);
						resolve(given);
					},
				});
				held.wake.resolve();
				over.signal.addEventListener("abort", () => resolve({ action: "cancel" }), { once: true });
				return promise;
			});
			const stopped = new Promise<never>((_resolve, reject) => {
				over.signal.addEventListener("abort", () => reject(new Error("The call was stopped.")), { once: true });
			});
			stopped.catch(() => undefined);
			return {
				...(await Promise.race([
					client.callTool(tool, args, { signal: over.signal, timeoutMs: CALL_MS }),
					stopped,
				])),
			};
		});
		result.catch(() => undefined);
		const held: Held = { asked, wake: Promise.withResolvers<void>(), result, stop: () => over.abort() };
		this.#held.set(line, held);
		const forget = () => void this.#held.delete(line);
		result.then(forget, forget);
		return held;
	}

	async #round(line: CallId, held: Held, signal?: AbortSignal): Promise<ServiceRound> {
		const stop = () => this.drop(line);
		const late = setTimeout(stop, ROUND_MS);
		signal?.addEventListener("abort", stop, { once: true });
		if (signal?.aborted) stop();
		try {
			if (held.asked.size === 0) await Promise.race([held.wake.promise, held.result]);
			held.wake = Promise.withResolvers<void>();
			if (held.asked.size === 0) return { kind: "complete", result: await held.result };
			return {
				kind: "input",
				requests: Object.fromEntries(
					[...held.asked].map(([key, { params }]) => [key, { method: "elicitation/create", params }]),
				),
			};
		} finally {
			clearTimeout(late);
			signal?.removeEventListener("abort", stop);
		}
	}
}
