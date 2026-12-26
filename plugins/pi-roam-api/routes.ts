// The API's routes. Each is `public`, never `crossSite`: Pi runs it without a sign-in, and still refuses a request made
// by another website's page. The key in the `Authorization` header is the whole of its access check; a signed-in
// browser's cookie or token counts for nothing here.

import { createHash } from "node:crypto";
import {
	type Ctx,
	contribute,
	type FacetHost,
	type JsonValue,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { bodyOf, numberIn, requestId, SendBody, StartBody } from "./bodies.ts";
import { guard, type Visitor } from "./guard.ts";
import { API_PATH } from "./own.ts";
import { checkProject, machinesOf, modelsOf, projectsOf, sessionAt, sessionsOf } from "./places.ts";
import { apiPlugin } from "./plugin.ts";
import { Refusal, refusalOf, refused } from "./refusal.ts";
import { ApiStore } from "./store.ts";
import { sha256 } from "./token.ts";
import { asPerson, madeNothing, make, outcomeAt, send, standOf, stop, toItsEnd, transcriptOf } from "./work.ts";

type Root = Ctx<PiRoamPrincipal>;

/** The longest a request waits for a message's answer, in seconds. */
export const WAIT_MAX = 60;

const STATES = ["idle", "working", "failed"];

/** What a route answers with: JSON, 200 unless said. */
type Answer = { readonly status?: number; readonly value: object };

/** Serves the API's routes. */
export function serveRoutes(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, apiPlugin.id("routes"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const store = self.get(ApiStore, {});
		const gate = guard(store);
		/** The starts under way, so that a repeat of one waits for it. */
		const starting = new Map<string, { readonly print: string; readonly made: Promise<SessionId> }>();

		const asServer = <T>(ctx: Ctx, act: (root: Root) => Promise<T>) => runtime.value.host.root(act, ctx);

		/** A route that runs `act` for whoever its key is. */
		const route =
			(act: (request: HttpRequest, visitor: Visitor, ctx: Ctx) => Promise<Answer>) =>
			async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
				let limited = true;
				try {
					const visitor = await asServer(ctx, (root) => gate.enter(request, root));
					limited = visitor.key.projects !== null;
					const { status = 200, value } = await act(request, visitor, ctx);
					// Cast: every answer is built of JSON; an `undefined` field is left out.
					return { kind: "json", status, value: value as JsonValue };
				} catch (error) {
					const refusal = refusalOf(error, limited);
					if (refusal !== undefined) return refused(refusal);
					// The caller hung up: nobody reads an answer.
					if (ctx.abortSignal?.aborted === true) throw error;
					reportError(`api: ${request.method} ${patternOf(request)} failed`, error, ctx);
					return refused(new Refusal("unavailable", "Pi could not do this now."));
				}
			};

		/** A route that reads as the key's maker. */
		const reading = (act: (request: HttpRequest, visitor: Visitor, ctx: Root) => Promise<object>) =>
			route(async (request, visitor, ctx) => ({
				value: await asPerson(runtime.value.host, visitor, ctx, (as) => act(request, visitor, as)),
			}));

		const session = (request: HttpRequest, { key }: Visitor, ctx: Root) =>
			sessionAt(key, request.params.session as WorkspaceId, ctx);

		/**
		 * What `act` reads of the request's session. A read may wait for its worker to start: its place is asked again
		 * before the answer goes out.
		 */
		const ofSession = async <T>(
			request: HttpRequest,
			visitor: Visitor,
			ctx: Root,
			act: (found: Awaited<ReturnType<typeof sessionAt>>) => Promise<T>,
		): Promise<T> => {
			const read = await act(await session(request, visitor, ctx));
			await session(request, visitor, ctx);
			return read;
		};

		const project = async (request: HttpRequest, { key }: Visitor, ctx: Root): Promise<WorkspaceId> => {
			const id = request.params.project as WorkspaceId;
			await checkProject(key, id, ctx);
			return id;
		};

		/** The session of the start `id` asks for: made now, being made, or made before. */
		const started = (visitor: Visitor, id: string, asked: StartBody, print: string): Promise<SessionId> => {
			const { host } = runtime.value;
			const key = visitor.key.id;
			const name = `${key} ${id}`;
			const running = starting.get(name);
			if (running !== undefined) {
				if (running.print !== print) throw idUsed();
				return running.made;
			}
			const made = toItsEnd(host, visitor, async (ctx) => {
				await checkProject(visitor.key, asked.project, ctx);
				const known = await store.ask({ key, request: id, print }, ctx);
				if (known.kind === "other") throw idUsed();
				if (known.kind === "known") {
					if (known.session !== "") return known.session;
					throw new Refusal(
						"start_unknown",
						"This start was interrupted, and it isn't known whether it made a session. Look in the list of sessions, then ask with a new id.",
					);
				}
				try {
					const session = await make(asked.project, asked, ctx);
					if (session === "refused")
						throw new Refusal("not_allowed", "The person who made this key may not start sessions there.");
					await store.made({ key, request: id, session }, ctx);
					return session;
				} catch (error) {
					if (error instanceof Refusal || madeNothing(error)) await store.unask({ key, request: id }, ctx);
					throw error;
				}
			}).finally(() => starting.delete(name));
			starting.set(name, { print, made });
			return made;
		};

		const get = {
			"": reading(async (_request, { key, person }, ctx) => ({
				key: { name: key.name, may: ["read", ...(["send", "start"] as const).filter((act) => key[act])] },
				for: person.name,
				projects: key.projects === null ? "all" : (await projectsOf(key, ctx)).map(({ id }) => id),
				expiresAt: key.expiresAt,
			})),
			projects: reading(async (_request, { key }, ctx) => ({ projects: await projectsOf(key, ctx) })),
			"projects/:project/machines": reading(async (request, visitor, ctx) => ({
				machines: await machinesOf(await project(request, visitor, ctx), ctx),
			})),
			"projects/:project/models": reading(async (request, visitor, ctx) => ({
				models: await modelsOf(await project(request, visitor, ctx), runtime.value.host, ctx),
			})),
			sessions: reading(async (request, { key }, ctx) => {
				const state = request.query.get("state") ?? undefined;
				if (state !== undefined && !STATES.includes(state))
					throw new Refusal("bad_request", `\`state\` is one of ${STATES.join(", ")}.`);
				const project = request.query.get("project") ?? undefined;
				const limit = numberIn(request, "limit", 1, 200, 50);
				return sessionsOf(key, { limit, ...(state && { state }), ...(project && { project }) }, ctx);
			}),
			"sessions/:session": reading((request, visitor, ctx) =>
				ofSession(request, visitor, ctx, async ({ session: id, ...found }) => ({
					id,
					...found,
					...(await standOf(visitor, id, ctx)),
				})),
			),
			"sessions/:session/messages": reading(async (request, visitor, ctx) => {
				const page = {
					limit: numberIn(request, "limit", 1, 100, 50),
					before: numberIn(request, "before", 1, Number.MAX_SAFE_INTEGER, undefined),
				};
				return ofSession(request, visitor, ctx, (found) => transcriptOf(visitor, found.session, page, ctx));
			}),
			"sessions/:session/messages/:message": route(async (request, visitor, ctx) => {
				const { message = "" } = request.params;
				const wait = numberIn(request, "wait", 0, WAIT_MAX, 0);
				const outcome = () =>
					asPerson(runtime.value.host, visitor, ctx, (as) =>
						ofSession(request, visitor, as, (found) =>
							outcomeAt(
								visitor,
								found.session,
								message,
								wait === 0 ? AbortSignal.abort() : AbortSignal.timeout(wait * 1_000),
								as,
							),
						),
					);
				if (wait === 0) return { value: { id: message, ...(await outcome()) } };
				const found = await gate.waiting(visitor.key, outcome);
				// Much can change in a minute: the key and its reach are asked again before the words go out.
				const now = await asServer(ctx, (root) => gate.check(request, root));
				await asPerson(runtime.value.host, now, ctx, (as) => session(request, now, as));
				return { value: { id: message, ...found } };
			}),
		};

		const post = {
			sessions: route(async (request, visitor) => {
				const { host } = runtime.value;
				const { key } = visitor;
				gate.may(key, "start");
				const id = requestId(request);
				const asked = await bodyOf(request, StartBody);
				// A folder of its own choosing would lead a key out of its projects.
				if (asked.location !== undefined && key.projects !== null)
					throw new Refusal("not_allowed", "A key limited to projects can't choose the machine or folder.");
				const made = await started(visitor, id, asked, printOf("start", asked));
				const text = asked.message;
				const message = text === undefined ? undefined : messageIdOf(key.id, id);
				await toItsEnd(host, visitor, async (ctx) => {
					// Made by an earlier request, it may be beyond this key by now.
					await sessionAt(key, made, ctx);
					if (text !== undefined && message !== undefined) await send(host, visitor, made, { message, text }, ctx);
				});
				return { status: 201, value: { session: made, ...(message && { message }) } };
			}),
			"sessions/:session/messages": route(async (request, visitor) => {
				const { host } = runtime.value;
				const { key } = visitor;
				gate.may(key, "send");
				const id = requestId(request);
				const asked = await bodyOf(request, SendBody);
				const message = messageIdOf(key.id, id);
				await toItsEnd(host, visitor, async (ctx) => {
					const to = (await session(request, visitor, ctx)).session;
					const known = await store.ask({ key: key.id, request: id, print: printOf(to, asked) }, ctx);
					if (known.kind === "other") throw idUsed();
					// Sent again when known: it may not have arrived, and the session takes one message once.
					await send(host, visitor, to, { ...asked, message }, ctx);
				});
				return { status: 202, value: { message } };
			}),
			"sessions/:session/stop": route(async (request, visitor) => {
				const { host } = runtime.value;
				gate.may(visitor.key, "send");
				const stopped = await toItsEnd(host, visitor, async (ctx) =>
					stop(host, visitor, (await session(request, visitor, ctx)).session, ctx),
				);
				return { value: { stopped } };
			}),
		};

		const at = (path: string) => (path === "" ? API_PATH : `${API_PATH}/${path}`);
		self.contribute(Http, {
			routes: Object.fromEntries([
				...Object.entries(get).map(([path, handler]) => [`GET ${at(path)}`, { public: true, handler }] as const),
				...Object.entries(post).map(([path, handler]) => [`POST ${at(path)}`, { public: true, handler }] as const),
			]),
		});
	});
}

const idUsed = () => new Refusal("request_id_used", "This `Idempotency-Key` was used for something else.");

/** What a request asks for, as a hash: a repeat has the same, whatever the order of its fields. */
export const printOf = (what: string, asked: object): string => sha256(JSON.stringify([what, sorted(asked)]));

const sorted = (value: unknown): unknown =>
	typeof value !== "object" || value === null
		? value
		: Object.entries(value)
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([name, each]) => [name, sorted(each)]);

/** The id of the message a key's request sends: the same for a repeat, and nothing another key can make. */
const messageIdOf = (key: string, request: string): string =>
	createHash("sha256")
		.update(JSON.stringify([key, request]))
		.digest("hex")
		.slice(0, 32);

/** `request`'s path without the ids in it, for a report. */
const patternOf = ({ path, params }: HttpRequest): string =>
	Object.entries(params).reduce((said, [name, value]) => said.replace(value, `:${name}`), path);
