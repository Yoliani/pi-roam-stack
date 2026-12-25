// What the page asks this plugin's server: one agent's plan limits, as its CLI reports them. The CLIs are signed in to
// the owner's accounts, so only the owner reads.

import { arr, int, method, num, obj, oneOf, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { usagePlugin } from "./plugin.ts";

/** The agents read, in the order they show. */
export const AGENTS = ["claude", "codex", "antigravity"] as const;
export const AgentId = oneOf(...AGENTS);
export type AgentId = Static<typeof AgentId>;

/** One limit: how much of it is used, and when it starts over. */
export const LimitWindow = obj({
	/** Unique within its agent. */
	id: str(),
	kind: oneOf("session", "weekly", "monthly", "other"),
	/** What it counts when not everything: a model or a family of models. */
	scope: opt(str()),
	/** Percent used, 0 to 100. */
	used: num({ min: 0, max: 100 }),
	/** Milliseconds since 1970; none: the CLI names no time (a window not started). */
	resetsAt: opt(int({ min: 0 })),
});
export type LimitWindow = Static<typeof LimitWindow>;

/**
 * Why there are no fresh limits: no CLI on this Pi's machine, not signed in, a sign-in without plan limits (an API
 * key), a CLI too old to say, or a read that failed (`detail`: its own words).
 */
export const Problem = obj({
	kind: oneOf("not-installed", "signed-out", "no-limits", "outdated", "failed"),
	detail: str(),
});
export type Problem = Static<typeof Problem>;

export const AgentUsage = obj({
	agent: AgentId,
	plan: opt(str()),
	/** After a failed read, the last good ones. */
	windows: arr(LimitWindow),
	/** When `windows` were read; none: never. */
	readAt: opt(int({ min: 0 })),
	problem: opt(Problem),
});
export type AgentUsage = Static<typeof AgentUsage>;

/** The agents' limits. Owner only. */
export const Usage = usagePlugin.remote("usage", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** An agent's limits, read anew when the last read is older than `maxAge` milliseconds. */
		read: method(obj({ agent: AgentId, maxAge: int({ min: 0 }) }), AgentUsage),
	},
});
