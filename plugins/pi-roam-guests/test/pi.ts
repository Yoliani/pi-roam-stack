// A throwaway Pi with this plugin, a scripted model and a fake Grok Bot: the bot's webhook is a server here, and it
// comes back through the plugin's real door. Only the connection out is replaced in the plugin's copy: the made-up
// public names lead to this machine. Nothing leaves it.

import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { GuestKind, GuestMention, Seats } from "../contract.ts";
import type { GuestsContext } from "../plugin.ts";
import { pluginCopy } from "./plugin-copy.ts";

export const HOOK = "https://hook.example.com/routine-7f3a";
export const HOOK_KEY = "hook-key-5c1d";
export const DOOR = "https://door.example.com";

/** Asks again until `done`, where nothing can be watched. The case's own time limit ends it. */
export async function eventually<T>(probe: () => Promise<T>, done: (now: T) => boolean): Promise<T> {
	for (;;) {
		const now = await probe();
		if (done(now)) return now;
		await new Promise((next) => setTimeout(next, 25));
	}
}

type Call = { readonly path: string; readonly headers: IncomingHttpHeaders; readonly context: string };

/** A Grok Bot's webhook: keeps what it was sent and answers `status`. */
export async function fakeBot() {
	const calls: Call[] = [];
	const bot = { status: 200, calls };
	const server = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			const body = JSON.parse(Buffer.concat(chunks).toString()) as { context: string };
			calls.push({ path: request.url ?? "", headers: request.headers, context: body.context });
			response.writeHead(bot.status, bot.status === 302 ? { location: "https://other.example.com/" } : {}).end("{}");
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	return Object.assign(bot, {
		port: (server.address() as AddressInfo).port,
		/** The `n`th call it got (from 1), once it is there. */
		call: (n: number): Promise<Call> =>
			eventually(
				async () => calls[n - 1] as Call,
				(call) => call !== undefined,
			),
		close: () => new Promise((done) => server.close(done)),
	});
}

/** What a call names its seat by. */
export const passIn = (text: string) => /call "([^"]+)"/.exec(text)?.[1] ?? "";

export async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	await new Promise((done) => server.close(done));
	return port;
}

/** This plugin's copy, its made-up public names leading to these ports. */
export async function copyFor(base: string, hook: number, door: number): Promise<string> {
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), base);
	const file = join(plugin, "server/reach.ts");
	const code = await readFile(file, "utf8");
	if (code.split("https.request(").length !== 2) throw new Error("reach.ts changed: replace its connection anew");
	const fake = `import http from "node:http";
const PORTS: Record<string, number> = { "hook.example.com": ${hook}, "door.example.com": ${door} };
const leadHome = (url: URL, options: http.RequestOptions, done: (response: http.IncomingMessage) => void) =>
	http.request(\`http://127.0.0.1:\${PORTS[url.hostname] ?? 1}\${url.pathname}\`, { ...options, agent: false }, done);
`;
	await writeFile(
		file,
		`${fake}${code.replace("https.request(", "leadHome(").replace('import https from "node:https";\n', "")}`,
	);
	return plugin;
}

export type TestPi = Awaited<ReturnType<typeof testPi>>;

export async function testPi() {
	const base = await realpath(await mkdtemp(join(tmpdir(), "guests-")));
	const bot = await fakeBot();
	const port = await freePort();
	let server: TestServer = await testServer(
		{ plugins: [await copyFor(base, bot.port, port), TEST_MODEL_PROVIDER] },
		context,
	);
	const owner = await machineOwner(server, context);
	const asServer = <T>(act: (ctx: GuestsContext) => Promise<T>) => server.host.root(act, context);
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: GuestsContext) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const by = { kind: "person", person: owner.person } as const;
	// Pi makes its vault as it starts; a secret before that is refused.
	await vaultIn(server);

	/** Runs `act` on a guest's settings as `who`. */
	const guest = <T>(
		thing: ThingId,
		act: (guest: Reference<typeof GuestKind.contract>, ctx: GuestsContext) => Promise<T>,
		{ who = owner as PiRoamPrincipal, workspace = root } = {},
	) => as(who, async (ctx) => act(await ctx.get(GuestKind.contract, { workspace, thing: thing as never }), ctx));

	/** Asks the door like the bot's connector does. */
	const ask = async (key: string, method: string, params: object = {}) => {
		const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
			method: "POST",
			headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
		});
		const text = await response.text();
		return { status: response.status, body: text === "" ? undefined : JSON.parse(text) };
	};

	return {
		bot,
		port,
		base,
		root,
		owner,
		by,
		asServer,
		as,
		guest,
		ask,
		server: () => server,
		/** Uses one of the door's tools: its words, `error: ` before them when it was refused. */
		use: async (key: string, name: string, args: object = {}): Promise<string> => {
			const { status, body } = await ask(key, "tools/call", { name, arguments: args });
			if (status !== 200) return `status ${status}`;
			if (body.error) return `error: ${body.error.message}`;
			return `${body.result.isError ? "error: " : ""}${body.result.content[0].text}`;
		},
		/** A guest, connected unless said otherwise; its key. */
		makeGuest: async (name: string, { workspace = root, connected = true } = {}) => {
			const thing = (await asServer(async (ctx) =>
				makeThing(await ctx.get(Things, {}), GuestKind, { workspace, name, input: { handle: name }, by }, ctx),
			)) as unknown as { thing: ThingId };
			const at = { workspace };
			await guest(thing.thing, (it, ctx) => withTicks(it, "configure")!.setPort({ port }, ctx), at);
			const { key } = await guest(thing.thing, (it, ctx) => withTicks(it, "configure")!.newKey({}, ctx), at);
			if (connected)
				await guest(
					thing.thing,
					async (it, ctx) => {
						await withTicks(it, "configure")!.setHook({ url: HOOK, key: HOOK_KEY }, ctx);
						await withTicks(it, "configure")!.setAddress({ address: DOOR }, ctx);
					},
					at,
				);
			return { guest: thing.thing, name, key };
		},
		place: (name: string, kind: Parameters<typeof makeWorkspace>[1], input: object, workspace = root) =>
			asServer(
				async (ctx) =>
					(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input, by } as never, ctx))
						.workspace,
			),
		/** A chat whose model answers with `script` in turn. */
		makeChat: async (
			script: readonly string[],
			{ workspace = root, name = "Shop", shared = true } = {},
		): Promise<SessionId> => {
			const provider = await testModelProvider(
				server,
				{ workspace: root, by: owner, name: uuidv7(), script },
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
			return asServer(async (ctx) => {
				const made = { workspace, name, input: { model, shared }, by };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
			});
		},
		/** Says `words` in a chat, calling the guests given, as `who`. */
		say: (
			session: SessionId,
			words: string,
			guests: readonly { readonly guest: ThingId; readonly name: string }[] = [],
			who: PiRoamPrincipal = owner,
		) =>
			as(who, async (ctx) => {
				const feed = await conversationOf(session, ctx);
				const parts = guests.map(({ guest, name }) => ({
					kind: "mention" as const,
					type: GuestMention.name,
					subject: { guest },
					label: name,
				}));
				const said = [...parts, `${parts.length > 0 ? " " : ""}${words}`];
				await withTicks(feed, "send")!.submit({ parts: said, whenBusy: "steer", requestId: uuidv7() }, ctx);
			}),
		/** A chat's entries, oldest first, once `done`. */
		entries: (
			session: SessionId,
			done: (entries: readonly EntryRecord[]) => boolean,
		): Promise<readonly EntryRecord[]> =>
			as(owner, async (ctx) => {
				const read = withTicks(await conversationOf(session, ctx), "read")!;
				return eventually(
					async () => (await read.entries({ limit: 100, order: "ascending" }, ctx)).items as EntryRecord[],
					done,
				);
			}),
		/** Who sits in a chat, once `done`. */
		seats: (session: SessionId, done: (seats: readonly { state: string; why: string; name: string }[]) => boolean) =>
			as(owner, async (ctx) => {
				const { seats } = await ctx.get(Seats, { session });
				return until(seats, done, within("the seats", ctx));
			}),
		sendAway: (session: SessionId, thing: ThingId) =>
			as(owner, async (ctx) => (await ctx.get(Seats, { session })).leave({ guest: thing }, ctx)),
		restart: async () => {
			server = await server.restart(context);
		},
		close: async () => {
			await server.close(context);
			await bot.close();
			await rm(base, { recursive: true, force: true });
		},
	};
}

/** Waits for a new Pi's vault. */
export const vaultIn = (server: Pick<TestServer, "host">) =>
	server.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(thing, (id) => id !== "", within("the vault", ctx));
	}, context);

/** A chat's main conversation. */
async function conversationOf(session: SessionId, ctx: GuestsContext) {
	const things = await ctx.get(ThingsList, {
		workspace: session as unknown as WorkspaceId,
		kind: AgentKind.name,
		from: "",
	});
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const at = { workspace: session as unknown as WorkspaceId, thing: idOf(AgentKind, row!)! };
	const agent = await ctx.get(AgentKind.contract, at);
	const main = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

export const answersIn = (entries: readonly EntryRecord[]) =>
	entries.filter(({ kind }) => kind === "pi.assistant").length;
export const postsIn = (entries: readonly EntryRecord[]) =>
	entries.filter(({ kind }) => kind === "edgardo.guests.post");
export const textOf = (entry: EntryRecord | undefined) => JSON.stringify(entry?.model ?? null);
