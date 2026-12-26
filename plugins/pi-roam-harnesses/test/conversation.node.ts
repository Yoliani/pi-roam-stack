// What the conversation's page tests do in the test's process: a folder on this device, and a conversation's stored row.
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { Saved } from "../acp/run.ts";
import type { ConversationId } from "../contract.ts";
import { ConversationStore } from "../store.ts";

/** A folder that is there; the scripted agent writes nothing in it. */
export async function workFolder(): Promise<string> {
	return tmpdir();
}

/** Stores `saved` as `conversation`'s row: a conversation as an earlier run left it. */
export async function store(conversation: ConversationId, saved: Saved): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(ConversationStore, {})).save({ conversation, saved }, ctx);
	}, context);
}
