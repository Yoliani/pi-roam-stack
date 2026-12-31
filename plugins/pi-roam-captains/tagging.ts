// Tags on the server: who may tag a captain, what it gets of that chat, and its answer there.
//
// Only a person tags, and only one whose words direct the captain anyway (`maySteer`). An agent's `@Name` is text, and an
// answer starts no run in the chat it goes to: so captains can't keep each other busy. The session's worker says which
// entry to look at; who wrote it and whom it names is read here.

import {
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	callerKeyOf,
	constant,
	contribute,
	deny,
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { isArchived, settle } from "./access.ts";
import { onSession, withSession } from "./control.ts";
import { shownFace } from "./faces.ts";
import { nameOf, sessionsIn } from "./members.ts";
import { CAPTAINS, captainsPlugin } from "./plugin.ts";
import type { Quoted } from "./spoken.ts";
import type { Led } from "./starts.ts";
import { isAdminAt } from "./steerers.ts";
import { CaptainStore, type TagRow } from "./store.ts";
import { FromChat, TaggedChat, Tags, type Unheard } from "./tag.ts";
import { tagNews } from "./texts.ts";
import { agentsMayRead, exchangeBefore, taggingIn } from "./transcript.ts";

type Root = Ctx<PiRoamPrincipal>;
type Host = ServerRuntime["host"];

/** How long a captain may answer a tag and look further back for it, in ms. */
export const TAG_LASTS = 24 * 3_600_000;

/** The most answers to one tag. */
const POSTS_MAX = 10;

/**
 * Whether person `person`'s words direct captain `led`: they may write in its chat, and while it has access outside its
 * place they are the one who gave it. An Admin above could write there too, but must not act through that access.
 */
export async function maySteer(person: PersonId, led: Led, root: Root): Promise<boolean> {
	const callerKey = callerKeyOf({ kind: "person", person });
	const access = await root.get(SessionAccess, { session: led.session, callerKey });
	if ((await until(access.answer, () => true, root))?.ticks.includes("send") !== true) return false;
	await settle(led.captain, root);
	const rows = await (await root.get(CaptainStore, {})).accessOf({ captain: led.captain }, root);
	return rows.every((row) => row.cleared || row.person === person);
}

type Info = { readonly parent: WorkspaceId | null } & (
	| { readonly present: false }
	| { readonly present: true; readonly private: boolean }
);

const infoOf = async (workspace: WorkspaceId, root: Root): Promise<Info> =>
	until((await root.get(Workspace, { workspace })).info, () => true, root);

/** Whether `chat` is, or stands in, a Private place that captain `captain` doesn't stand in. */
async function isApart(chat: SessionId, captain: WorkspaceId, root: Root): Promise<boolean> {
	const above = async (from: WorkspaceId) => {
		const places: { readonly workspace: WorkspaceId; readonly shut: boolean }[] = [];
		for (let at: WorkspaceId | null = from; at !== null; ) {
			const info: Info = await infoOf(at, root);
			places.push({ workspace: at, shut: info.present && info.private });
			at = info.parent;
		}
		return places;
	};
	const own = new Set((await above(captain)).map(({ workspace }) => workspace));
	return (await above(chat)).some(({ workspace, shut }) => shut && !own.has(workspace));
}

/** Whether what others said in `chat` may be shown to captain `led` by `person`'s tag: they could let it in there. */
const mayShow = async (person: PersonId, chat: SessionId, led: Led, root: Root) =>
	(await isAdminAt(person, chat, root)) || (await agentsMayRead(led.session, chat, root));

/** Whether a captain may still answer a tag. */
export const isOpen = ({ state, at }: TagRow) => state !== "closed" && epochNow() - at < TAG_LASTS;

/** Whether captain `led` may read `chat` now as somebody who may show it that tagged it there and waits for its answer. */
export async function readsByTag(led: Led, chat: SessionId, root: Root): Promise<boolean> {
	const rows = await (await root.get(CaptainStore, {})).tagsOf({ captain: led.captain }, root);
	for (const row of rows)
		if (
			row.chat === chat &&
			isOpen(row) &&
			(await isAdminAt(row.person, chat, root)) &&
			(await maySteer(row.person, led, root))
		)
			return true;
	return false;
}

/** Whether captain `led` got tag `tag` of `chat`, answered or not. */
export async function wasTagged(led: Led, chat: SessionId, tag: number | undefined, root: Root): Promise<boolean> {
	if (tag === undefined) return false;
	const row = await (await root.get(CaptainStore, {})).tag({ chat, tag, captain: led.captain }, root);
	return row !== null && (row.state !== "closed" || row.posts > 0);
}

/** Whether captain `led` can't hear anything now: it or its chat is archived, or its chat isn't in its place. */
export const isAway = async ({ captain, session }: Led, root: Root) =>
	(await isArchived(captain, root)) ||
	(await isArchived(session, root)) ||
	!(await sessionsIn(captain, root)).some((each) => each.session === session);

const note = (host: Host, chat: SessionId, led: Led, tag: number, why: Unheard, root: Root) =>
	withSession(host, TaggedChat, { session: chat }, root, (there, own) =>
		there.note({ captain: led.captain, name: led.name, why, request: `tag-note:${led.captain}:${tag}` }, own),
	);

/** Gives captain `led` the message `said` of `chat` that tags it, or says there why it can't. Safe to repeat. */
async function bring(host: Host, chat: SessionId, led: Led, said: Quoted & { person: PersonId }, root: Root) {
	const store = await root.get(CaptainStore, {});
	const { captain } = led;
	const { person, entry: tag, text } = said;
	const who = said.name ?? "";
	const row = { chat, tag, captain, person, at: epochNow(), posts: 0 };
	const why = (await isAway(led, root)) ? "away" : (await maySteer(person, led, root)) ? undefined : "may";
	if (why !== undefined) {
		await note(host, chat, led, tag, why, root);
		await store.putTag({ ...row, state: "closed" }, root);
		return;
	}
	const shows = await mayShow(person, chat, led, root);
	const quotes = shows || !(await isApart(chat, captain, root)) ? await exchangeBefore(host, chat, tag, root) : null;
	const before =
		quotes === null
			? null
			: await Promise.all(
					quotes.map(async ({ person, name, from, text }) => ({
						who: name ?? (from === "agent" ? "The chat's agent" : from),
						text,
						directs: person !== undefined && (await maySteer(person, led, root)),
					})),
				);
	const { parent } = await infoOf(chat, root);
	const name = await nameOf(chat, root);
	const place = parent === null ? "" : await nameOf(parent, root);
	// Stored first: it may answer before the send returns.
	await store.putTag({ ...row, state: "sending" }, root);
	const news = tagNews({ chat, tag, name, place, who, said: text, before, further: shows });
	const entry = { kind: FromChat.kind, data: { chat, tag, name, who, said: text } };
	const author = { ...CAPTAINS, name: "Tagged" };
	const input = { text: news, author, entry, requestId: `tag:${chat}:${tag}`, whenBusy: "steer" as const };
	await onSession(host, led.session, root, (control, own) => control.send(input, own));
	await store.tagSent({ chat, tag, captain }, root);
}

/** Gives entry `tag` of `chat` to each captain it tags. Safe to repeat: whoever has it already gets nothing again. */
async function bringAll(host: Host, chat: SessionId, tag: number, root: Root): Promise<void> {
	const store = await root.get(CaptainStore, {});
	const said = await taggingIn(host, chat, tag, root);
	if (said === undefined) return;
	const brought = [...said.captains].map(async ([captain, called]) => {
		const row = await store.of({ captain }, root);
		if (row === null || row.session === "" || row.session === chat) return;
		const known = await store.tag({ chat, tag, captain }, root);
		if (known !== null && (known.state !== "sending" || known.posts > 0)) return;
		// By the name the message has: who may not see it learns no other.
		await bring(host, chat, { ...row, session: row.session, name: called }, said, root);
	});
	// One that can't be reached now keeps none of the others back.
	for (const each of await Promise.allSettled(brought)) if (each.status === "rejected") throw each.reason;
}

/** Serves `Tags` on `host`, and goes on with the tags a stop of this Pi cut off. */
export function serveTags(host: FacetHost<PiRoamPrincipal>): void {
	/** Those on their way: asked for again meanwhile, one is not sent twice at once. */
	const running = new Map<string, Promise<void>>();
	/**
	 * In the server's own time: the worker that tells of a tag may stop itself right after its chat's run, and with it its
	 * call, before the captain's worker is up.
	 */
	const hear = ({ host }: ServerRuntime, chat: SessionId, tag: number): Promise<void> => {
		const key = `${chat}:${tag}`;
		const now =
			running.get(key) ??
			host.root((root) => bringAll(host, chat, tag, root), BACKGROUND_CONTEXT).finally(() => running.delete(key));
		running.set(key, now);
		return now;
	};
	contribute(host, captainsPlugin.id("tags-resumed"), (self) => {
		const store = self.get(CaptainStore, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			for (const row of await store.tagsSending({}, ctx))
				if (isOpen(row))
					await hear(runtime.value, row.chat, row.tag).catch((error) =>
						reportError(`captains: a tag in ${row.chat} did not reach its captain`, error, ctx),
					);
		});
	});
	host.serve(
		Tags,
		(_params, _principal, { session: chat }, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				tagged: async ({ entry }) => {
					await hear(runtime.value, chat, entry);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("captains: a session's own worker says who was tagged there"),
				),
		},
	);
}

/** Puts captain `led`'s answer to tag `tag` in `chat`. Without `more` that is its last: the tag, and what it gave, end. */
export async function replyTo(
	host: Host,
	led: Led,
	{ chat, tag, text, more, call }: { chat: SessionId; tag: number; text: string; more: boolean; call: string },
	root: Root,
): Promise<void> {
	const store = await root.get(CaptainStore, {});
	const { captain, session, name } = led;
	const row = await store.tag({ chat, tag, captain }, root);
	if (row === null || !isOpen(row))
		throw forbidden(
			"captains: this tag is over or was never yours. A tag ends with your answer, or after a day. To write there " +
				"again, somebody tags you again.",
		);
	if (row.posts >= POSTS_MAX) throw invalid("args", `captains: at most ${POSTS_MAX} answers to one tag`);
	if (await isArchived(chat, root)) throw forbidden("captains: that chat is archived or gone");
	const post = { captain, session, name, face: shownFace(led.face, captain), text, request: `tag-post:${call}` };
	await withSession(host, TaggedChat, { session: chat }, root, (there, own) => there.post(post, own));
	await store.tagPosted({ chat, tag, captain, over: !more }, root);
}

/** Captain `led`'s run ended: says so, once, in each chat it was tagged in and left without a word. */
export async function leftOpen(host: Host, led: Led, root: Root): Promise<void> {
	const store = await root.get(CaptainStore, {});
	for (const row of await store.tagsOf({ captain: led.captain }, root)) {
		if (row.state !== "sent" || row.posts > 0 || !isOpen(row) || (await isArchived(row.chat, root))) continue;
		await note(host, row.chat, led, row.tag, "open", root);
		await store.tagTold({ chat: row.chat, tag: row.tag, captain: led.captain }, root);
	}
}
