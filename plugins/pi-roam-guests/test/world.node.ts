// What the page tests need of the test process: a chat with a scripted model, a guest, and its words in that chat.
import { EventEmitter } from "node:events";
import https from "node:https";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type PersonId,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { ChatWorker, GuestKind } from "../contract.ts";
import { Captain, fakes } from "./fakes/captains/contract.ts";
import { freePort, passIn, vaultIn } from "./pi.ts";

type Person = { readonly person: PersonId; readonly name: string };
const signedIn = ({ person, name }: Person) => ({ kind: "person", person, name }) as const;

/** A new chat of `by` in `workspace`, its model answering `script` in turn. */
export async function makeChat(workspace: WorkspaceId, by: Person, script: readonly string[]) {
	const server = caseServer();
	const provider = await testModelProvider(server, { workspace, by: signedIn(by) as never, script }, context);
	const session = await server.host.root(async (ctx) => {
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		const made = { workspace, name: "Shop", input, by: { kind: "person", person: by.person } } as const;
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	}, context);
	const conversation = await (await server.client(signedIn(by), context)).root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		return (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	}, context);
	return { session, conversation };
}

/** A guest's words in a chat, as the door puts them there. */
export async function saidBy(session: SessionId, guest: ThingId, name: string, text: string): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(ChatWorker, { session })).post({ guest, name, text, request: "test:1", turn: false }, ctx);
	}, context);
}

/** A captain of the stand-in in `workspace`, its chat answering `script`; `giver`: only their words direct it. */
export async function makeCaptain(
	workspace: WorkspaceId,
	by: Person,
	name: string,
	script: string[],
	giver?: PersonId,
) {
	const captain = await caseServer().host.root(async (ctx) => {
		const made = { workspace, name, input: {}, by: { kind: "person", person: by.person } } as const;
		return (await makeWorkspace(await ctx.get(Things, {}), Captain, made, ctx)).workspace;
	}, context);
	const place = await makeChat(captain, by, script);
	const line = { session: place.session, name, about: `Keeps the numbers of ${name}` };
	fakes().set(captain, giver === undefined ? line : { ...line, giver });
	return { captain, ...place };
}

/** A guest's message in a captain's chat, as the door puts it there. */
export async function toldBy(session: SessionId, guest: ThingId, name: string, text: string): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(ChatWorker, { session })).letter(
			{ guest, name, text, letter: "test-1", captain: session as never, lift: "" },
			ctx,
		);
	}, context);
}

const request = https.request;
/** The calls whose webhook hasn't answered yet, and what it answers those that come; none: they wait. */
const waiting: ((status: number) => void)[] = [];
let answers: number | undefined;
/** What the newest call says, and how the door is reached. */
let newest = "";
const doors = new Map<ThingId, { readonly port: number; readonly key: string }>();

/** Connects a guest to a webhook and a door in this process. A call waits until `hook` says how it ends. */
export async function connect(workspace: WorkspaceId, by: Person, guest: ThingId): Promise<void> {
	https.request = ((url: URL, _options: object, done: (response: object) => void) => {
		if (url.hostname !== "hook.example.com") throw new Error("a page test calls nobody");
		const end = (statusCode: number) => done({ statusCode, destroy: () => {} });
		return Object.assign(new EventEmitter(), {
			end: (body: string) => {
				newest = (JSON.parse(body) as { context: string }).context;
				if (answers === undefined) waiting.push(end);
				else setImmediate(end, answers);
			},
		});
	}) as never;
	await vaultIn(caseServer());
	const port = await freePort();
	const key = await (await caseServer().client(signedIn(by), context)).root(async (ctx) => {
		const it = withTicks(await ctx.get(GuestKind.contract, { workspace, thing: guest as never }), "configure")!;
		await it.setHook({ url: "https://hook.example.com/routine", key: "key" }, ctx);
		await it.setPort({ port }, ctx);
		return (await it.newKey({}, ctx)).key;
	}, context);
	doors.set(guest, { port, key });
}

/** How the webhook answers from now on, those that wait too. */
export async function hook(status: number): Promise<void> {
	answers = status;
	for (const end of waiting.splice(0)) end(status);
}

/** Puts the way out back, as it was before `connect`. */
export async function unhook(): Promise<void> {
	await hook(200);
	answers = undefined;
	https.request = request;
	doors.clear();
}

/** What a guest answers to its newest call, through the door. */
export async function answered(guest: ThingId, text: string): Promise<void> {
	const { port, key } = doors.get(guest)!;
	const params = { name: "pi_answer", arguments: { call: passIn(newest), text } };
	const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
		method: "POST",
		headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }),
	});
	const { result } = (await response.json()) as { result?: { isError: boolean } };
	if (result?.isError !== false) throw new Error("the door took no answer");
}

export async function withFace(workspace: WorkspaceId, by: Person, guest: ThingId, face: string): Promise<void> {
	await (await caseServer().client(signedIn(by), context)).root(async (ctx) => {
		const it = await ctx.get(GuestKind.contract, { workspace, thing: guest as never });
		await withTicks(it, "configure")!.introduce({ face }, ctx);
	}, context);
}
