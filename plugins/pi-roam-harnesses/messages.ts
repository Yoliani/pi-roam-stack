// The plugin's texts people read.

import { harnessesPlugin } from "./plugin.ts";

export const messages = harnessesPlugin.messages({
	en: {
		kindTitle: "Harness conversation",
		view: "Conversation",
		tickRead: "Read",
		tickWrite: "Send",
		tickApprove: "Approve and configure",
		harness: "Harness",
		folder: "Folder on this device (a full path or ~/…)",
		folderMissing: "Name the folder the agent works in.",
		folderNotFull: "The folder must be a full path, such as /Users/you/project or ~/project.",
		notAFolder: "That folder isn't there on this device.",
		prompt: (harness: string) => `Message ${harness}`,
		send: "Send",
		stop: "Stop",
		empty: (harness: string, billing: string) =>
			`${harness} works in this folder with its own tools, its own settings and ${billing}.`,
		thought: "Thinking",
		you: "You",
		message: "Message",
		showMore: "Show more",
		showLess: "Show less",
		copyAnswer: "Copy answer",
		copied: "Copied",
		toolFailed: "Failed",
		toolStopped: "Stopped",
		starting: (harness: string) => `Starting ${harness}…`,
		working: "Working…",
		waiting: "Waiting for your answer",
		noDevice: "The harness runs on a machine you may not use here.",
		busy: "The agent is still working on the last message.",
		noQuestion: "That question was already answered.",
		noSetting: "The harness doesn't offer that setting now.",
		search: "Search",
		noneFound: "Nothing matches.",
		chooseHarness: "Work with another agent",
		workWith: "Open beside this chat",
		questionTitle: "Answer a harness",
	},
});
