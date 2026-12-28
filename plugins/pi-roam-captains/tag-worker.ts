// Tags in a session: its worker tells the server of each message that names a captain, writes what a captain answers here,
// and, in a captain's own chat, says when a run ended.

import {
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	epochNow,
	type FacetHost,
	type FacetSelf,
	type PiRoamPrincipal,
	reportError,
	sleep,
	until,
	untilAborted,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type Conversation,
	type EntryRecord,
	GenerationTask,
	hook,
	type WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { getThingWith, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { type CrewId, CrewKind } from "./contract.ts";
import { CAPTAINS, captainsPlugin } from "./plugin.ts";
import { tagsIn } from "./spoken.ts";
import { CaptainMention, CaptainPost, TaggedChat, TagNote, Tags } from "./tag.ts";
import { TAGGED, TAGGED_ITSELF, tookBackText } from "./texts.ts";
import { CaptainChat, RuleTakenBack } from "./turns.ts";

/** How many entries back a worker that starts looks: the message that started it is among them. */
const WINDOW = 20;

/** A message older than this tags nobody any more, in ms. */
const FRESH = 3_600_000;

/** The waits before each next try to tell the server, in ms. */
const RETRIES = [1_000, 10_000, 60_000];

type Entry = Parameters<Conversation["admit"]>[1] & { readonly type: "write" };

/** Installs all of it on a session's worker; `own`: the captain whose chat this session is, if it is one's. */
export function serveTagWorker(
	host: FacetHost<PiRoamPrincipal>,
	self: FacetSelf,
	own: () => WorkspaceId | undefined,
): void {
	mentionExpander(self, CaptainMention, {
		ids: ({ captain }) => [["workspace", captain]],
		available: () => ({ kind: "readable" }),
		expand: async ({ captain }) => {
			const text = captain === own() ? TAGGED_ITSELF : TAGGED;
			return { kind: "expanded", attributes: [], content: [{ type: "text", text }] };
		},
	});
	contribute(host, captainsPlugin.id("tags-heard"), (part) => {
		const harness = part.registry(SessionHarness);
		const settings = part.registry(SessionSettings);
		part.onLive(async (ctx) => {
			for (;;) {
				const open = (await until(harness, (now) => now !== undefined && !now.closing, ctx))!;
				const set = await until(settings, (now) => now?.known === true && !now.ended, ctx);
				if (set?.known !== true) return;
				const main = await open.durable.conversation(conversationId(set.main), ctx);
				const scope = withCancel(ctx);
				try {
					if (main !== undefined) await hear(main, ctx, scope.context);
					// Another main conversation, or the harness opened anew.
					await Promise.race([
						until(harness, (now) => now !== open, scope.context),
						until(settings, (now) => now?.known !== true || now.main !== set.main, scope.context),
					]);
				} finally {
					scope.cancel();
				}
			}
		});
	});
	host.serve(
		CaptainChat,
		(_params, _principal, _admitted, self) => {
			const write = writerOf(self);
			return {
				tookBack: ({ who, rule, crew, request }, ctx) => {
					const { content } = inputDraft({ ...CAPTAINS, name: "Rules" }, tookBackText(who, rule, crew), []);
					const model = [{ role: "user" as const, content, timestamp: epochNow() }];
					return write(request, { kind: RuleTakenBack.kind, data: { who, rule, crew }, model }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("captains: only the server writes here")),
		},
	);
	host.serve(
		TaggedChat,
		(_params, _principal, _admitted, self) => {
			const write = writerOf(self);
			return {
				post: ({ captain, session, name, face, text, request }, ctx) => {
					const author = { kind: "agent", session, name } as const;
					const { entry, content } = inputDraft(author, text, [], {
						kind: CaptainPost.kind,
						data: { captain, face, text },
					});
					// The chat's agent reads it with its next request; it gets no turn for it.
					const model = [{ role: "user" as const, content, timestamp: epochNow() }];
					return write(request, { ...entry, model }, ctx);
				},
				note: ({ captain, name, why, request }, ctx) =>
					write(request, { kind: TagNote.kind, data: { captain, name, why } }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("captains: only the server writes here")),
		},
	);
}

type Registries = Pick<Parameters<Parameters<typeof contribute>[2]>[0], "registry">;

/** What writes an entry into the session's main conversation, each request once, and starts no run. */
function writerOf(self: Registries) {
	const harness = self.registry(SessionHarness);
	const settings = self.registry(SessionSettings);
	return async (requestId: string, entry: Entry["entry"], ctx: Context) => {
		const open = (await until(harness, (now) => now !== undefined, ctx))!;
		const set = await until(settings, (now) => now?.known === true, ctx);
		if (set?.known !== true) throw new Error("captains: this chat has no conversation");
		const main = (await open.durable.conversation(conversationId(set.main), ctx))!;
		await open.ready(ctx);
		await main.commit(async (tx) => {
			if ((await tx.submissionByRequest(main.id, requestId)) !== undefined) return;
			await main.admit(tx, { type: "write", requestId, entry });
		}, ctx);
		return null;
	};
}

/** Tells the server of each entry of `main` that tags a captain, until `context` ends. */
async function hear(main: Conversation, ctx: Ctx<PiRoamPrincipal>, context: Context): Promise<void> {
	const watch = await main.watch(context, { min: WINDOW });
	let last = 0;
	const tell = async (entry: number) => {
		for (let tries = 0; ; tries++) {
			try {
				await (await ctx.get(Tags, {})).tagged({ entry }, ctx);
				return;
			} catch (error) {
				if (context.abortSignal?.aborted === true) return;
				const wait = RETRIES[tries];
				if (wait === undefined) return reportError("captains: a tag did not reach the server", error, ctx);
				await sleep(wait, context).catch(() => undefined);
			}
		}
	};
	const look = (entries: readonly EntryRecord[]) => {
		for (const entry of entries) {
			if (entry.id <= last) continue;
			last = entry.id;
			// Copied along with the chat it was said in.
			if (entry.conversationId !== main.id) continue;
			const found = tagsIn(entry);
			if (found !== undefined && epochNow() - (found.at ?? 0) < FRESH) void tell(entry.id);
		}
	};
	watch.start(async (call) => {
		if (call.kind === "value") look(call.value.entries);
	});
	look(watch.value.entries);
	void untilAborted(context)
		.catch(() => undefined)
		.finally(() => void watch.stop());
}

/** In a captain's chat: its run ended, so whoever tagged it hears if no answer came. */
export function tagHooks(crew: CrewId, main: () => string | undefined, host: WorkerRuntime["host"]) {
	return [
		hook(GenerationTask, {
			onRunEnd: async (_end, api) => {
				if (conversationKey(api.conversationId) !== main()) return;
				await host
					.root(
						async (ctx) => (await getThingWith(CrewKind, crew, "work", ctx)).tagsLeft({}, ctx),
						BACKGROUND_CONTEXT,
					)
					.catch((error) => reportError("captains: a chat was not told that its tag has no answer yet", error));
			},
		}),
	];
}
