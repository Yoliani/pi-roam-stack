// The harness conversation on the server: its store, the running ones, and what one is for a caller. The things layer
// admits by the kind's ticks; each call that drives a harness also needs the caller's Use (Work, for agents) of This
// device where they see the conversation, read at the call: the harness edits files and runs commands there.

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
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { inHome } from "./acp/launch.ts";
import { resting } from "./acp/run.ts";
import { type Conversation, ConversationKind } from "./contract.ts";
import { serveHere } from "./engine/here-server.ts";
import { serveLists } from "./engine/lists-server.ts";
import { servePermissions } from "./engine/permissions-server.ts";
import { serveEngine } from "./engine/server.ts";
import { HARNESSES } from "./harnesses.ts";
import { messages } from "./messages.ts";
import { Runs, serveRuns } from "./runs.ts";
import { ConversationStore, serveStore } from "./store.ts";

/** A conversation whose row is gone (it was just deleted). */
const GONE: Conversation = {
	harness: "claude-code",
	machine: "",
	folder: "",
	status: "idle",
	turn: 0,
	error: "",
	entries: [],
	permissions: [],
	settings: [],
};

/** This device's thing; `""`: there is none. */
const thisDevice = async (ctx: Ctx<PiRoamPrincipal>) =>
	(await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;

/** Refuses a caller who may not use `machine` (`""`: This device) at `workspace`, now. */
async function checkUse(
	machine: string,
	workspace: WorkspaceId,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (caller.kind === "server") return;
	const at = machine === "" ? await thisDevice(ctx) : (machine as ThingId);
	if (at === "") throw forbidden("harnesses: there is no This device", { message: messages.message("noDevice") });
	checkMachine(at, caller, await machineAnswer(await ctx.get(Things, {}), workspace, at, caller, ctx));
}

/** Refuses a folder that is neither a full path nor in the home folder (`~`, `~/project`). */
function checkFull(folder: string): void {
	if (!isAbsolute(inHome(folder, "/")))
		throw invalid("args", "harnesses: folder is not a full path", { message: messages.message("folderNotFull") });
}

/** Refuses a folder that isn't a full path to a folder on This device. */
async function checkFolder(folder: string): Promise<void> {
	checkFull(folder);
	const found = await stat(folder).catch(() => undefined);
	if (found?.isDirectory() !== true)
		throw invalid("args", "harnesses: folder is not a folder on This device", {
			message: messages.message("notAFolder"),
		});
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveRuns(host);
	serveEngine(host, self);
	serveHere(host);
	serveLists(host);
	servePermissions(host);
	thingServer(host, ConversationKind, {
		policy: { restrict: {} },
		implement: ({ thing: conversation, workspace, caller, self }) => {
			const store = self.get(ConversationStore, {});
			const runs = self.get(Runs, {});
			const savedOf = async (ctx: Ctx<PiRoamPrincipal>) => {
				const saved = (await store.rows.one.page({ conversation }, 1, ctx)).items[0];
				await checkUse(saved?.machine ?? "", workspace, caller, ctx);
				return saved;
			};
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
					const saved = await savedOf(ctx);
					// Another machine answers for its own folders when the harness starts there.
					if (saved?.machine === undefined) await checkFolder(saved?.folder ?? "");
					const { turn } = await runs.prompt({ conversation, workspace, text }, ctx);
					if (turn === 0)
						throw invalid("args", "harnesses: a turn is under way", { message: messages.message("busy") });
					return { turn };
				},
				stop: async (ctx) => {
					await savedOf(ctx);
					return runs.stop({ conversation }, ctx);
				},
				answer: async (args, ctx) => {
					await savedOf(ctx);
					if (!(await runs.answer({ conversation, ...args }, ctx)))
						throw invalid("args", "harnesses: no such question", { message: messages.message("noQuestion") });
					return null;
				},
				configure: async (args, ctx) => {
					await savedOf(ctx);
					if (!(await runs.configure({ conversation, ...args }, ctx)))
						throw invalid("args", "harnesses: no such setting", { message: messages.message("noSetting") });
					return null;
				},
			};
		},
		// Runs nothing, and says nothing of the disk: the folder is looked at when a prompt passed the device's check.
		making: async ({ thing, by, input: { harness, machine, folder, model } }, ctx) => {
			checkFull(folder);
			// One an agent makes asks before it acts. Here only a mode can say so: a harness that needs more stays out.
			const isAgents = by.kind === "agent";
			const { title, starts } = HARNESSES[harness];
			const asking = starts.ask;
			if (isAgents && (asking.env !== undefined || asking.unasked !== undefined))
				throw forbidden(
					`harnesses: ${title} wouldn't ask before it acts in a conversation of its own, so an agent can't start one. api("edgardo__harnesses__conversation") says which you can start as subagents`,
					{ message: messages.message("agentAsksNothing", title) },
				);
			const elsewhere = machine === undefined || machine === (await thisDevice(ctx)) ? undefined : machine;
			const start = model ?? HARNESSES[harness].model;
			const chosen: Record<string, string> = {
				...(start === undefined ? {} : { model: start }),
				...(isAgents && asking.mode !== undefined ? { mode: asking.mode } : {}),
			};
			const saved = {
				harness,
				...(elsewhere === undefined ? {} : { machine: elsewhere }),
				folder: elsewhere === undefined ? inHome(folder, homedir()) : folder,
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
