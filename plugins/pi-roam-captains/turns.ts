// What a captain's own chat shows that nobody wrote: its quiet turn, and the rules it learned. And the server's way in.

import { bool, method, obj, Session, SessionId, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { PostKind } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";

/** It was quiet: a turn to put things in order before its context starts fresh. */
export const QuietTurn = captainsPlugin.entry<Record<string, never>>("quiet-turn");

/** A captain wrote a rule in its Rules, or in its Crew rules (`crew`): people read it here in its exact words. */
export const LearnedRule = captainsPlugin.entry<{ captain: WorkspaceId; rule: string; crew: boolean }>("learned-rule");

/** A person took one back; the captain reads it with its next request. */
export const RuleTakenBack = captainsPlugin.entry<{ who: string; rule: string; crew: boolean }>("rule-taken-back");

/** What a crew session got of the board after a round of tools. */
export type BoardNewsData = {
	posts: { kind: PostKind; name: string; text: string; files: string[]; overlaps: string[] }[];
	/** How many come with the next round, and how many were too old to be told. */
	left: number;
	old: number;
};
export const BoardNews = captainsPlugin.entry<BoardNewsData>("board-news");

/** The worker of a captain's own chat, for the server alone: writes there, each `request` once, and starts no run. */
export const CaptainChat = captainsPlugin.remote("captain-chat", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { tookBack: method(obj({ who: str(), rule: str(), crew: bool(), request: str() })) },
});
