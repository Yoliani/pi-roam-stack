// The Antigravity conversation on the server: its store, the running ones, and what one is for a caller. The things
// layer admits by the kind's ticks; each call that drives `agy` also needs the caller's Use (Work, for agents) of This
// device where they see the conversation, read at the call: `agy` edits files and runs commands there.

import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import {
	type Caller,
	type Ctx,
	defineFacet,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { resting } from "./agy/run.ts";
import { type Conversation, ConversationKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { serveProvider } from "./provider-server.ts";
import { Runs, serveRuns } from "./runs.ts";
import { ConversationStore, serveStore } from "./store.ts";

/** A conversation whose row is gone (it was just deleted). */
const GONE: Conversation = {
	folder: "",
	status: "idle",
	turn: 0,
	error: "",
	entries: [],
	permissions: [],
	settings: [],
};

/** Refuses a caller who may not use This device at `workspace`, now. */
async function checkDevice(workspace: WorkspaceId, caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "server") return;
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "")
		throw forbidden("antigravity: there is no This device", { message: messages.message("noDevice") });
	checkMachine(device, caller, await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx));
}

/** Refuses a folder that isn't a full path to a folder on This device. */
async function checkFolder(folder: string): Promise<void> {
	if (!isAbsolute(folder))
		throw invalid("args", "antigravity: folder is not a full path", { message: messages.message("folderNotFull") });
	const found = await stat(folder).catch(() => undefined);
	if (found?.isDirectory() !== true)
		throw invalid("args", "antigravity: folder is not a folder on This device", {
			message: messages.message("notAFolder"),
		});
}

export default defineFacet((host, self) => {
	serveProvider(host, self);
	serveStore(host);
	serveRuns(host);
	thingServer(host, ConversationKind, {
		policy: { restrict: {} },
		implement: ({ thing: conversation, workspace, caller, self }) => {
			const store = self.get(ConversationStore, {});
			const runs = self.get(Runs, {});
			const row = self.liveQuery(store.rows.one, { conversation }, { first: 1 });
			return {
				conversation: () =>
					self.derive([runs.live, row], ([live, { rows }]) =>
						Object.hasOwn(live, conversation)
							? live[conversation]!
							: rows[0] === undefined
								? GONE
								: resting(rows[0]),
					),
				prompt: async ({ text }, ctx) => {
					await checkDevice(workspace, caller, ctx);
					const saved = (await store.rows.one.page({ conversation }, 1, ctx)).items[0];
					await checkFolder(saved?.folder ?? "");
					const { turn } = await runs.prompt({ conversation, text }, ctx);
					if (turn === 0)
						throw invalid("args", "antigravity: a turn is under way", { message: messages.message("busy") });
					return { turn };
				},
				stop: async (ctx) => {
					await checkDevice(workspace, caller, ctx);
					return runs.stop({ conversation }, ctx);
				},
				answer: async (args, ctx) => {
					await checkDevice(workspace, caller, ctx);
					if (!(await runs.answer({ conversation, ...args }, ctx)))
						throw invalid("args", "antigravity: no such question", { message: messages.message("noQuestion") });
					return null;
				},
				configure: async (args, ctx) => {
					await checkDevice(workspace, caller, ctx);
					if (!(await runs.configure({ conversation, ...args }, ctx)))
						throw invalid("args", "antigravity: no such setting", { message: messages.message("noSetting") });
					return null;
				},
			};
		},
		// Runs nothing, and says nothing of the disk: the folder is looked at when a prompt passed the device's check.
		making: async ({ thing, input: { folder: named, model } }, ctx) => {
			const folder = named.replace(/^~(?=\/|$)/, () => homedir());
			if (!isAbsolute(folder))
				throw invalid("args", "antigravity: folder is not a full path", {
					message: messages.message("folderNotFull"),
				});
			const chosen: Record<string, string> = model === undefined ? {} : { model };
			const saved = {
				folder,
				session: "",
				turn: 0,
				error: "",
				entries: [],
				settings: [],
				chosen,
			};
			await (await ctx.get(ConversationStore, {})).start({ conversation: thing, saved }, ctx);
		},
		deleted: async (conversation, ctx) => {
			await (await ctx.get(Runs, {})).close({ conversation }, ctx);
			await (await ctx.get(ConversationStore, {})).clear({ conversation }, ctx);
		},
	});
});
