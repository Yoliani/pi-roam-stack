// What a page test does in the test's process, on the case's server: a session, and commands its agents start there.
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	type PersonId,
	type PluginName,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { AgentShell, type CommandId } from "../own.ts";
import { CommandStore } from "../store.ts";

export async function makeSession(workspace: WorkspaceId, person: PersonId | null, name: string): Promise<SessionId> {
	return caseServer().host.root(async (ctx) => {
		// Whoever makes one is its Admin.
		const by =
			person === null
				? { kind: "plugin" as const, plugin: "edgardo.shell" as PluginName }
				: { kind: "person" as const, person };
		const made = { workspace, name, input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	}, context);
}

export async function thisDevice(): Promise<MachineId> {
	return caseServer().host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
		context,
	);
}

/** Starts `commands` as the session's agents do, in a new folder. */
export async function start(session: SessionId, commands: string[]): Promise<CommandId[]> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "shell-page-work-"))));
	const location = { machine: await thisDevice(), folder };
	const client = await caseServer().client({ kind: "worker", session }, context);
	return client.root(async (ctx) => {
		const own = await ctx.get(AgentShell, { session });
		const made = await own.start({ location, commands, tells: false, conversation: "900001" as never }, ctx);
		return made.commands.map(({ id }) => id);
	}, context);
}

/** Opens a named shell as the session's agents do, and has it run `command`. */
export async function openShell(session: SessionId, name: string, command: string): Promise<void> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "shell-page-work-"))));
	const location = { machine: await thisDevice(), folder };
	const client = await caseServer().client({ kind: "worker", session }, context);
	await client.root(async (ctx) => {
		const own = await ctx.get(AgentShell, { session });
		await own.open({ name, location, conversation: "900001" as never }, ctx);
		await own.send({ name, command, ms: 0 }, ctx);
	}, context);
}

/** Tells the server, as the session's worker does, that its agent waits for `commands`. */
export async function waitFor(session: SessionId, commands: string[]): Promise<void> {
	const location = { machine: await thisDevice(), folder: ids.folder(await realpath(tmpdir())) };
	const client = await caseServer().client({ kind: "worker", session }, context);
	await client.root(async (ctx) => {
		const calls = commands.map((command, index) => ({
			call: `call-${index}`,
			command,
			startedAt: epochOf(Date.now() - 65_000),
			conversation: "1" as never,
			location,
		}));
		await (await ctx.get(AgentShell, { session })).report({ calls, moved: [] }, ctx);
	}, context);
}

export async function stored(session: SessionId) {
	return caseServer().host.root(async (ctx) => {
		const rows = await (await ctx.get(CommandStore, {})).ofSession({ session }, ctx);
		return rows.map(({ id, running, why, exit, start: times }) => ({ id, running, why, exit, times }));
	}, context);
}
