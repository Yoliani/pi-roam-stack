import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { annotationsPlugin } from "./plugin.ts";

export const CommentOnSelection: Command = {
	id: annotationsPlugin.id("comment"),
	title: messages.message("commentCommand"),
	keys: ["ctrl+alt+c"],
};
