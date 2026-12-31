// A throwaway Pi with this plugin, a scripted model and a fake Grok Bot: the bot's webhook is a server here, and it
// comes back through the plugin's real door. Only the connection out is replaced in the plugin's copy: the made-up
// public names lead to this machine. Nothing leaves it.

import { access, cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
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
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { GuestKind, GuestMention, Seats } from "../contract.ts";
import type { GuestsContext } from "../plugin.ts";
import { Captain, fakes } from "./fakes/captains/contract.ts";
import { HarnessProvider } from "./fakes/harness.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { exportsOf } from "./real.ts";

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

/** The stand-in for the Captains plugin, as version `version`. */
export async function captainsCopy(base: string, version = "0.16.0"): Promise<string> {
	const folder = join(base, "captains");
	await cp(join(import.meta.dirname, "fakes/captains"), folder, { recursive: true });
	const manifest = join(folder, "plugin.json");
	await writeFile(manifest, (await readFile(manifest, "utf8")).replace('"0.16.0"', JSON.stringify(version)));
	return folder;
}

const HOLD = "\u0002";

/**
 * The test's model, which can do more in a script: `$LETTER` is the id of the newest guest's message, `$SEEN` the newest
 * message it got, and an answer of `hold` waits for the test. With `COUNTED` first, the answers go by how often it was
 * asked, which a compaction doesn't change; what is asked for a summary doesn't count.
 */
export async function modelCopy(base: string): Promise<string> {
	const folder = join(base, "model");
	await cp(TEST_MODEL_PROVIDER, folder, { recursive: true });
	const file = join(folder, "worker.ts");
	const code = await readFile(file, "utf8");
	const at = 'faux.setResponses([answerOf(script[Math.min(answered, script.length - 1)] ?? "ok")]);';
	if (code.split(at).length !== 2) throw new Error("the test model provider changed: change its answers anew");
	const more = `import { existsSync, writeFileSync } from "node:fs";
let asked = 0;
const textIn = (context) => JSON.stringify(context.messages);
async function scriptedAnswer(script, answered, context) {
	const counts = script[0] === "${COUNTED}";
	const newest = context.messages.filter(({ role }) => role === "user").at(-1);
	if (counts && textIn(context).includes("context summarization assistant")) return answerOf("A summary of what was said.");
	const steps = counts ? script.slice(1) : script;
	let answer = steps[Math.min(counts ? asked++ : answered, steps.length - 1)] ?? "ok";
	if (answer.startsWith("${HOLD}")) {
		const [, path, rest] = answer.split("${HOLD}");
		writeFileSync(path + ".held", "");
		while (!existsSync(path)) await new Promise((done) => setTimeout(done, 20));
		answer = rest;
	}
	const letter = (textIn(context).match(/message: \\\\"([^"\\\\]+)/g)?.at(-1) ?? "").split('"').at(-1) ?? "";
	const seen = (typeof newest?.content === "string" ? newest.content : (newest?.content ?? []).map(({ text }) => text).join(" "));
	return answerOf(answer.replaceAll("$LETTER", letter).replaceAll("$SEEN", () => seen));
}
`;
	await writeFile(
		file,
		`// @ts-nocheck\n${more}${code.replace(at, "faux.setResponses([() => scriptedAnswer(script, answered, context)]);")}`,
	);
	return folder;
}

/** The first line of a script that goes by how often the model was asked. */
export const COUNTED = "#counted";

/** The same model as one of Agent harnesses. */
export async function harnessCopy(base: string, model: string): Promise<string> {
	const folder = join(base, "agent-harnesses");
	await cp(model, folder, { recursive: true });
	const change = async (name: string, changes: readonly (readonly [string, string])[]) => {
		let text = await readFile(join(folder, name), "utf8");
		for (const [from, to] of changes) {
			if (!text.includes(from)) throw new Error("the test model provider changed: change its copy anew");
			text = text.replaceAll(from, to);
		}
		await writeFile(join(folder, name), text);
	};
	await change("contract.ts", [
		['plugin("pi.test-model-provider")', 'plugin("edgardo.harnesses")'],
		['.thing("faux"', '.thing("provider"'],
		['"faux" as ProviderTypeId', '"agent-harnesses" as ProviderTypeId'],
		['api: "faux"', 'api: "agent-harness"'],
	]);
	await change("worker.ts", [
		["fauxProvider({ provider: FAUX_PROVIDER })", 'fauxProvider({ provider: FAUX_PROVIDER, api: "agent-harness" })'],
	]);
	await change("plugin.json", [
		['"pi.test-model-provider"', '"edgardo.harnesses"'],
		['"title"', '"version": "0.10.0",\n\t"title"'],
	]);
	return folder;
}

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** The real Captains plugin's folder, to run every test with it: `CAPTAINS_DIR=<folder> npm test`. */
export const REAL = process.env.CAPTAINS_DIR === undefined ? undefined : resolve(process.env.CAPTAINS_DIR);

type MakeCaptain = { readonly workspace?: WorkspaceId; readonly about?: string; readonly giver?: PagePerson };
type Crew = Record<"setAbout" | "giveAccess" | "endAccess", (args: object, ctx: GuestsContext) => Promise<unknown>>;

const deviceOf = (server: TestServer) =>
	server.host.root(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value, context);
/** A real captain's own chat, once it is made. */
export const chatOf = (server: TestServer, captain: WorkspaceId) =>
	server.host.root(
		(ctx) =>
			eventually(
				async () => {
					const [facts] = await (await ctx.get(Things, {})).factsOf({ rows: [captain] }, ctx);
					return (facts?.summary as { readonly session?: SessionId | null } | null)?.session as SessionId;
				},
				(chat) => Boolean(chat),
			),
		context,
	);

/** `captains`: the version of the stand-in for the Captains plugin, or the real one's folder; `none`: it isn't there. */
export async function testPi({
	captains = REAL ?? "0.16.0",
	more = async () => [],
}: {
	readonly captains?: string;
	/** Makes more plugins in the test's folder; answers where they are. */
	readonly more?: (base: string) => Promise<string[]>;
} = {}) {
	const isReal = captains.startsWith("/");
	const base = await realpath(await mkdtemp(join(tmpdir(), "guests-")));
	const bot = await fakeBot();
	const port = await freePort();
	const start = async () => {
		const model = await modelCopy(base);
		const plugins = [
			await copyFor(base, bot.port, port),
			...(captains === "none"
				? []
				: [isReal ? await pluginCopy(captains, base) : await captainsCopy(base, captains)]),
			await harnessCopy(base, model),
			...(await more(base)),
		];
		return testServer({ plugins, shipped: [model] }, context);
	};
	let server: TestServer = await start().catch(async (error: unknown) => {
		// Else the bot's server keeps the run from ending.
		await bot.close();
		await rm(base, { recursive: true, force: true });
		throw error;
	});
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

	const made = {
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
		/** An answer of the model that waits, once it is asked for it, until the test lets it go. */
		hold: (name: string, answer: string) => `${HOLD}${join(base, name)}${HOLD}${answer}`,
		held: (name: string) =>
			eventually(
				() =>
					access(join(base, `${name}.held`)).then(
						() => true,
						() => false,
					),
				(isHeld) => isHeld,
			),
		letGo: (name: string) => writeFile(join(base, name), ""),
		/** Has a chat's context summed up before its next request. */
		compactSoon: (session: SessionId) =>
			asServer(async (ctx) => {
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: await agentOf(session, ctx) });
				const conversation = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
				const compaction = { reserveTokens: 127_000, keepRecentTokens: 0 };
				await withTicks(agent, "configure")!.setCompaction({ conversation, compaction }, ctx);
			}),
		/** Gives a chat a model that is a harness, by the stand-in. */
		onHarness: async (session: SessionId, script: readonly string[]) => {
			const provider = await asServer(
				async (ctx) =>
					(
						await makeThing(
							await ctx.get(Things, {}),
							HarnessProvider,
							{ workspace: root, name: uuidv7(), input: { script: [...script] }, by },
							ctx,
						)
					).thing,
			);
			await made.setModel(session, provider as unknown as ThingId, "faux-1");
		},
		/** Gives a chat's main conversation another model. */
		setModel: async (session: SessionId, provider: ThingId, name: string) => {
			const model = { provider, model: name, thinking: "off" } as never;
			await asServer(async (ctx) => {
				const at = { workspace: session, thing: await agentOf(session, ctx) };
				const agent = await ctx.get(AgentKind.contract, at);
				const conversation = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
				await withTicks(agent, "configure")!.setModel({ conversation, model }, ctx);
			});
		},
		/** A captain whose chat's model answers with `script`. `giver`: they gave it access, so only their words direct it. */
		makeCaptain: async (
			name: string,
			script: readonly string[],
			{ workspace = root, about = `${name}'s line`, giver }: MakeCaptain = {},
		) => {
			const provider = await testModelProvider(
				server,
				{ workspace: root, by: owner, name: uuidv7(), script },
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
			const input = isReal ? { model, location: { kind: "scratch", machine: await deviceOf(server) } } : {};
			const captain = await asServer(
				async (ctx) =>
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							Captain,
							{ workspace, name, input: input as never, by },
							ctx,
						)
					).workspace,
			);
			let chat: SessionId;
			if (isReal) {
				chat = await chatOf(server, captain);
				if (REAL !== undefined) await made.onCrew(captain, owner, (crew, ctx) => crew.setAbout({ about }, ctx));
			} else {
				chat = await made.makeChat(script, { workspace: captain, name });
				fakes().set(captain, { session: chat, name, about });
			}
			if (giver !== undefined) await made.setGiver(captain, giver);
			return { captain, chat, name };
		},
		/** Has `giver` give the captain access outside its place, so that only their words direct it; `null`: takes it back. */
		setGiver: async (captain: WorkspaceId, giver: PagePerson | null) => {
			if (isReal)
				return void (await made.onCrew(captain, giver ?? owner, (crew, ctx) =>
					giver === null
						? crew.endAccess({}, ctx)
						: crew.giveAccess({ wish: { role: "editor", places: [root] } }, ctx),
				));
			const fake = fakes().get(captain)!;
			if (giver === null) delete fake.giver;
			else fake.giver = giver.person;
		},
		/** The real plugin's crew thing, as `who`. */
		onCrew: async (
			captain: WorkspaceId,
			who: PagePerson,
			act: (crew: Crew, ctx: GuestsContext) => Promise<unknown>,
		) => {
			// Cast: a thing's kind, of which only what every kind has is used.
			const { CrewKind } = (await exportsOf(REAL!, "contract.ts")) as { CrewKind: typeof GuestKind };
			return as(who, async (ctx) => {
				const { list } = await ctx.get(ThingsList, { workspace: captain, kind: CrewKind.name, from: "" });
				const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the crew", ctx))).rows;
				const crew = await ctx.get(CrewKind.contract, { workspace: captain, thing: idOf(CrewKind, row!)! });
				// Cast: the kind is the real plugin's, which isn't this plugin's to import.
				return act(withTicks(crew as never, "edit" as never) as unknown as Crew, ctx);
			});
		},
		/** Archives a place, as the owner does, or brings it back. */
		archive: (workspace: WorkspaceId, archived: boolean, parent = root) =>
			as(owner, async (ctx) => {
				const place = withTicks(await ctx.get(Workspace, { workspace: parent }), "move");
				await place!.archiveWorkspace({ workspace, archived }, ctx);
			}),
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
	return made;
}

/** Waits for a new Pi's vault. */
export const vaultIn = (server: Pick<TestServer, "host">) =>
	server.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(thing, (id) => id !== "", within("the vault", ctx));
	}, context);

export const lettersIn = (entries: readonly EntryRecord[]) =>
	entries.filter(({ kind }) => kind === "edgardo.guests.letter");
/** What the chat shows went out to a guest. */
export const letterAnswersIn = (entries: readonly EntryRecord[]) =>
	entries.flatMap(({ kind, data }) =>
		kind === "edgardo.guests.letter-answer" ? [(data as { readonly text: string }).text] : [],
	);

async function agentOf(session: SessionId, ctx: GuestsContext) {
	const at = { workspace: session as unknown as WorkspaceId, kind: AgentKind.name, from: "" } as const;
	const { list } = await ctx.get(ThingsList, at);
	const [row] = (await until(list, (now) => now.rows.length > 0, within("the agent", ctx))).rows;
	return idOf(AgentKind, row!)!;
}

/** A chat's main conversation. */
export async function conversationOf(session: SessionId, ctx: GuestsContext) {
	const at = { workspace: session as unknown as WorkspaceId, thing: await agentOf(session, ctx) };
	const agent = await ctx.get(AgentKind.contract, at);
	const main = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

export const answersIn = (entries: readonly EntryRecord[]) =>
	entries.filter(({ kind }) => kind === "pi.assistant").length;
export const postsIn = (entries: readonly EntryRecord[]) =>
	entries.filter(({ kind }) => kind === "edgardo.guests.post");
export const textOf = (entry: EntryRecord | undefined) => JSON.stringify(entry?.model ?? null);
