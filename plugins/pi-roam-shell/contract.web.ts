// The plugin's names on the page: the tab with a session's commands: at one of them, or at `""`, the list; and the command that moves one.

import { type Command, plugin } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { CommandId } from "./own.ts";
import { shellPlugin } from "./plugin.ts";

export const CommandsPane = plugin(shellPlugin.name).sidePart<CommandId | "">("pane");

/** Moves the `bash` command the agent waits for to the background; its key does what it always did while none is. */
export const MoveCommand: Command = {
	id: shellPlugin.id("move"),
	title: messages.message("move"),
	keys: ["ctrl+b"],
};
