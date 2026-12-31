// The chat's side: tells the server who was called and what was said, puts a guest's answer in, and says to the chat's
// agent what a guest is. Adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import {
	allow,
	type Context,
	constant,
	contribute,
	defineFacet,
	deny,
	reportError,
	sleep,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineExtension,
	type Extension,
	section,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	shownText,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { aroundText, CALLED } from "./agent-text.ts";
import { answerTool } from "./chat/letters.ts";
import { type HubCalls, listen } from "./chat/listen.ts";
import { lockHooks } from "./chat/lock.ts";
import { post, postLetter } from "./chat/post.ts";
import { linesBefore } from "./chat/spoken.ts";
import { ChatWorker, GuestMention, Hub } from "./contract.ts";
import { type GuestsContext, guestsPlugin } from "./plugin.ts";

/** How long a chat nobody has open may take to start. */
const OPENS_WITHIN_MS = 15_000;
const PAGE_LINES = 30;

export default defineFacet((host, self) => {
	let open: OpenHarness | undefined;
	let main: ConversationId | undefined;
	let changed = () => {};
	const failed = (error: unknown) => reportError("guests", error);

	mentionExpander(self, GuestMention, {
		ids: () => [],
		available: () => ({ kind: "readable" }),
		expand: async () => ({ kind: "expanded", attributes: [], content: [{ type: "text", text: CALLED }] }),
	});
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: guestsPlugin.id("chats"),
			// Here and not beside the tool below, which goes when a pick ends: a run that began locked stays so.
			hooks: lockHooks(),
			sections: [
				// What the agent read first stays, so that a new guest never sends the whole prompt again.
				section("guests", async ({ conversationId: id, shown }, context) => {
					if (id !== main) return undefined;
					const kept = shownText(shown, "guests");
					if (kept !== undefined) return kept;
					const { guests } = await chord(
						async (ctx: GuestsContext) => (await ctx.get(Hub, {})).here({}, ctx),
						context,
					);
					return guests.length === 0 ? undefined : aroundText(guests);
				}),
			],
		}),
	]);

	// The tool a captain answers a guest with: only in a chat such a guest may write to, and only as long.
	contribute(host, guestsPlugin.id("letters"), (part) => {
		const hub = part.get(Hub, {});
		const harness = part.registry(SessionHarness);
		const none: readonly Extension[] = [];
		const letters = [defineExtension({ name: guestsPlugin.id("letters"), tools: [answerTool(harness)] })];
		const given = part.writable<readonly Extension[]>(none);
		part.contribute(HarnessPlugins, given);
		const settle = () => given.set(hub.written.value ? letters : none);
		part.on(hub.written, settle);
		part.onLive(async () => settle());
	});
	contribute(host, guestsPlugin.id("listening"), (part) => {
		part.on(part.registry(SessionHarness), ({ value }) => {
			open = value;
			changed();
		});
		part.on(part.registry(SessionSettings), ({ value }) => {
			main = value?.known && !value.ended ? conversationId(value.main) : undefined;
			changed();
		});
		part.onLive(async (context) => {
			const hub: HubCalls = {
				here: async () => (await context.get(Hub, {})).here({}, context),
				heard: async (news) => (await context.get(Hub, {})).heard(news, context),
			};
			let current: string | undefined;
			let stop: (() => Promise<unknown>) | undefined;
			let work = Promise.resolve();
			const settle = async () => {
				const now = open !== undefined && main !== undefined ? String(main) : undefined;
				if (now === current) return;
				await stop?.();
				stop = undefined;
				current = now;
				if (open === undefined || main === undefined) return;
				const { durable } = open;
				const own = await durable.conversation(main, context);
				if (own === undefined) return;
				stop = await listen(own, (read, ctx) => durable.commit(read, ctx), hub, failed, context);
			};
			changed = () => {
				work = work.then(settle).catch((error: unknown) => {
					if (!context.abortSignal?.aborted) failed(error);
				});
			};
			changed();
			try {
				await untilAborted(context);
			} finally {
				changed = () => {};
				await work;
				await stop?.();
			}
		});
	});

	/** The open chat; one nobody looks at starts for this. */
	async function chat(context: Context) {
		for (const end = Date.now() + OPENS_WITHIN_MS; ; ) {
			const own =
				open !== undefined && main !== undefined ? await open.durable.conversation(main, context) : undefined;
			if (open !== undefined && own !== undefined) return { own, open };
			if (Date.now() > end) throw new Error("guests: the chat did not open");
			await sleep(100, context);
		}
	}
	host.serve(
		ChatWorker,
		() => ({
			page: async ({ before }, ctx) => linesBefore((await chat(ctx)).own, before, PAGE_LINES, ctx),
			post: async (said, ctx) => {
				const { own, open } = await chat(ctx);
				await post(said, own, open, ctx);
				return null;
			},
			letter: async (said, ctx) => {
				const { open } = await chat(ctx);
				await postLetter(said, open, ctx);
				return null;
			},
		}),
		{ admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : deny("The server only")) },
	);
});
