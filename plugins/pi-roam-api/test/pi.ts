// A throwaway Pi with this plugin and a scripted model: the real server, its session workers real processes. The tests
// call its HTTP address as a script would.

import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { API_PATH, ApiSettings, type NewKey } from "../own.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** What a request got: its status, its headers and its JSON. */
export type Got = {
	readonly status: number;
	readonly headers: Readonly<Record<string, string | string[] | undefined>>;
	// Tests read the fields they expect.
	// biome-ignore lint/suspicious/noExplicitAny: any answer of the API.
	readonly body: any;
};

/** What a test key is unless its case says otherwise. */
const ALL: NewKey = { name: "Test", send: true, start: true, projects: null, expiresAt: null };

/** A copy of this plugin without its node_modules: a plugin root may not hold Pi's own plugins. */
export async function pluginCopy(base: string): Promise<string> {
	const plugin = join(base, "api");
	await cp(HERE, plugin, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	return plugin;
}

/** Starts one, its API on; `close` ends it and removes its folders. */
export async function testPi() {
	const base = await realpath(await mkdtemp(join(tmpdir(), "api-")));
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "api-work-"))));
	let server = await testServer({ plugins: [await pluginCopy(base), TEST_MODEL_PROVIDER] }, context);
	const owner = await machineOwner(server, context);
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const as = <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server.host.root(act, context, { principal: who });
	const by = (person: PersonId) => ({ kind: "person", person }) as const;

	/** Sends a request exactly as given: what a script or another website's page would. */
	const raw = (method: string, path: string, headers: Record<string, string>, body?: string): Promise<Got> =>
		new Promise((resolve, reject) => {
			const sent = request({ host: "127.0.0.1", port: server.port, method, path, headers }, (response) => {
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("error", reject);
				response.on("end", () => {
					const text = Buffer.concat(chunks).toString();
					let json: unknown = text;
					try {
						json = JSON.parse(text);
					} catch {
						// Pi's own answers are plain text.
					}
					resolve({ status: response.statusCode ?? 0, headers: response.headers, body: json });
				});
			});
			sent.on("error", reject);
			sent.end(body);
		});

	let count = 0;
	return {
		get server() {
			return server;
		},
		/** Stops the server and starts it again on the same data. */
		restart: async () => {
			server = await server.restart(context);
		},
		owner,
		root,
		folder,
		asServer,
		as,
		raw,
		settings: <T>(
			act: (settings: ApiObject, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
			who: PiRoamPrincipal = owner,
		) => as(who, async (ctx) => act(await ctx.get(ApiSettings, {}), ctx)),
		/** A new key; everything, everywhere, unless said. */
		key: (limits: Partial<NewKey> = {}, who: PiRoamPrincipal = owner) =>
			as(who, async (ctx) => (await ctx.get(ApiSettings, {})).make({ ...ALL, ...limits }, ctx)),
		get: (key: string, path: string) => raw("GET", `${API_PATH}${path}`, { authorization: `Bearer ${key}` }),
		/** A POST with an id of its own unless `id` says one. */
		post: (key: string, path: string, body: object = {}, id = `request-${count++}-${Date.now()}`) =>
			raw(
				"POST",
				`${API_PATH}${path}`,
				{ authorization: `Bearer ${key}`, "content-type": "application/json", "idempotency-key": id },
				JSON.stringify(body),
			),
		/** A model answering each request with the next of `script`. */
		model: async (name: string, script: string[]): Promise<ModelChoice> => ({
			provider: await testModelProvider(server, { workspace: root, by: owner, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off",
		}),
		project: (name: string, model: ModelChoice | null, workspace: WorkspaceId = root): Promise<WorkspaceId> =>
			asServer(async (ctx) => {
				const made = { workspace, name, input: { folder, model }, by: by(owner.person) };
				return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
			}),
		session: (name: string, workspace: WorkspaceId): Promise<SessionId> =>
			asServer(async (ctx) => {
				const made = { workspace, name, input: {}, by: by(owner.person) };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
			}),
		close: async () => {
			await server.close(context);
			for (const each of [base, folder]) await rm(each, { recursive: true, force: true });
		},
	};
}

type ApiObject = Reference<typeof ApiSettings>;
