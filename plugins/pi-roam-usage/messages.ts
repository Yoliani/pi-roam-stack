// The plugin's texts people read.

import { usagePlugin } from "./plugin.ts";

export const messages = usagePlugin.messages({
	en: {
		title: "Usage limits",
		open: "Usage limits",
		openWith: (agent: string, limit: string, left: number) => `Usage limits: ${agent}, ${limit}, ${left}% left`,
		refresh: "Refresh",
		left: (percent: number) => `${percent}% left`,
		session: "Session",
		weekly: "Weekly",
		monthly: "Monthly",
		scoped: (scope: string, limit: string) => `${scope} · ${limit}`,
		reading: "Reading…",
		resetsIn: (time: string) => `resets in ${time}`,
		resetsNow: "resets now",
		days: (days: number, hours: number) => (hours === 0 ? `${days}d` : `${days}d ${hours}h`),
		hours: (hours: number, minutes: number) => (minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`),
		minutes: (minutes: number) => `${minutes}m`,
		signedOut: (command: string) => `Not signed in. Run ${command} in a terminal.`,
		noLimits: "This sign-in has no plan limits.",
		outdated: "Update its CLI to see limits.",
		failed: "Couldn't read the limits.",
		failedSince: (time: string) => `Couldn't refresh. These are from ${time} ago.`,
		noLimitsNow: "It reported no limits.",
		noneInstalled: "No Claude Code, Codex or Antigravity CLI on this Pi's machine.",
	},
});
