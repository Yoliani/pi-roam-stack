// Where a discussion's model calls are made. Pi keeps a model provider's request code, a plan's command-line agent as
// much as an API, only on a session's worker, and there it has a model ready only once the session names it. So each
// run of a discussion gets a session of its own, which nobody but the Pi's owner sees, names its models one after the
// other, calls them there side by side, and removes it. No conversation is ever begun in it: a call has text, no tools,
// no files, and no agent.

import { tmpdir } from "node:os";
import {
	type Context,
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Call, type Reply, Room } from "./own.ts";
import { councilPlugin } from "./plugin.ts";

type Host = ServerRuntime["host"];
type Root = Ctx<PiRoamPrincipal>;

/** How long each try to reach a session's worker may take, in ms: one held while it starts may never come live. */
const TRIES = [15_000, 30_000, 60_000];

export type Calls = {
	/** Has the models of `choices` ready for `ask`, as far as they can be. */
	ready(choices: readonly ModelChoice[], context: Context): Promise<void>;
	ask(call: Call, context: Context): Promise<Reply>;
};

/** Opens a session in `place` for calls; `kept` stores its id before anything else happens in it. */
export async function openRoom(
	host: Host,
	place: WorkspaceId,
	name: string,
	kept: (session: SessionId) => Promise<unknown>,
	/** The Pi's life: a Stop doesn't end the make, or nobody would know which session to remove. */
	context: Context,
): Promise<Calls> {
	const session = await host.root(async (root) => {
		const device = (await root.get(OneThing, { kind: ThisDevice.name })).thing.value;
		const input = {
			shared: false,
			model: null,
			// A folder there already: a scratch one would stay behind each time.
			...(device === ""
				? {}
				: { location: { kind: "folder", location: { machine: device as MachineId, folder: tmpdir() } } as const }),
		};
		const by = { kind: "plugin", plugin: councilPlugin.name } as const;
		return sessionOf(
			(
				await makeWorkspace(
					await root.get(Things, {}),
					SessionWorkspace,
					{ workspace: place, name, input, by },
					root,
				)
			).workspace,
		);
	}, context);
	await kept(session);
	// Nothing ever works in it, so it works nowhere: no rules, skills or servers of a folder are looked for.
	await host.root(async (root) => (await agentOf(session, root)).moveLocation!({ location: null }, root), context);
	const missing = new Set<string>();
	return {
		ready: async (choices, within) => {
			for (const choice of new Map(choices.map((each) => [keyOf(each), each])).values()) {
				try {
					await host.root(
						async (root) => (await agentOf(session, root)).setModel!({ model: choice }, root),
						within,
					);
				} catch (error) {
					within.abortSignal?.throwIfAborted();
					// Not offered any more: its member fails, the others go on.
					missing.add(keyOf(choice));
					reportError(`council: ${keyOf(choice)} can't be used`, error, within);
					continue;
				}
				const reply = await onRoom(host, session, within, (room, root) => room.has(choice, root));
				if (reply.kind === "failed") missing.add(keyOf(choice));
			}
		},
		// Once: a call that may have gone out is never made again.
		ask: async (call, within) =>
			missing.has(keyOf(call.model))
				? { kind: "failed", text: "Pi doesn't have this model ready.", cut: false, cost: 0 }
				: host.root(async (root) => (await root.get(Room, { session })).ask(call, root), within),
	};
}

const keyOf = ({ provider, model }: ModelChoice) => `${provider}/${model}`;

async function agentOf(session: SessionId, root: Root) {
	// Cast: a session is a workspace, by the same id.
	const workspace = session as string as WorkspaceId;
	const things = await root.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
	const { rows } = await until(things.list, (found) => found.rows.length > 0, root);
	return root.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, rows[0]!)! });
}

async function onRoom<T>(
	host: Host,
	session: SessionId,
	context: Context,
	act: (room: Awaited<ReturnType<typeof roomAt>>, root: Root) => Promise<T>,
): Promise<T> {
	for (const [index, time] of TRIES.entries()) {
		const deadline = AbortSignal.timeout(time);
		try {
			return await host.root(
				async (root) => act(await roomAt(session, root), root),
				withAbortSignal(deadline, context),
			);
		} catch (error) {
			if (!deadline.aborted || context.abortSignal?.aborted === true || index === TRIES.length - 1) throw error;
		}
	}
	throw new Error("unreachable: the last try answers or throws");
}

const roomAt = (session: SessionId, root: Root) => root.get(Room, { session });

/** Removes session `session`, if it is still there; `false`: it could not. */
export async function closeRoom(host: Host, session: SessionId, context: Context): Promise<boolean> {
	const workspace = session as string as WorkspaceId;
	try {
		await host.root(async (root) => {
			const things = await root.get(Things, {});
			if ((await things.archivedOf({ workspaces: [workspace] }, root)).length === 0) return;
			const { parent } = await until((await root.get(Workspace, { workspace })).info, () => true, root);
			if (parent === null) return;
			const place = withTicks(await root.get(Workspace, { workspace: parent }), "move");
			await place?.removeWorkspace({ workspace }, root);
		}, context);
		return true;
	} catch (error) {
		reportError(`council: the session ${session} of a discussion was not removed`, error, context);
		return false;
	}
}
