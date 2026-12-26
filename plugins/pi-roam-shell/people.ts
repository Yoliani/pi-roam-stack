// The commands as people see them: those of a session, and those on a machine. What a person may do with one follows
// their role on its machine, as with Pi's terminals: See shows it, Use stops it and starts it again. Also the answer to
// another plugin that asks which sessions have something running.

import {
	type Ctx,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type RegistryValue,
	type SessionId,
	untilAborted,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAccess, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { admitPresent, admitUser, checkUse } from "./access.ts";
import { exitOf } from "./agents.ts";
import { type Engine, EngineNow, engineOf } from "./engine.ts";
import { lastLines } from "./output.ts";
import { type CommandId, type CommandRow, MachineCommands, Running, SessionCommands } from "./own.ts";
import { type CommandRecord, CommandStore, noCommand } from "./store.ts";

/** The most of a command's output a page shows. */
const SHOWN = 20_000;

type Access = CommandRow["access"];

/** Keeps `revision` moving with each change the engine tells of `session` (`""`: of any), whichever engine it is. */
async function follow(
	now: RegistryValue<Engine | undefined>,
	session: SessionId | "",
	revision: Writable<number>,
	ctx: Ctx,
): Promise<void> {
	const changed = () => revision.set(revision.value + 1);
	let engine: Engine | undefined;
	let unwatch = () => {};
	const take = (next: Engine | undefined) => {
		if (next === engine) return;
		unwatch();
		engine = next;
		unwatch = next?.watch(session, changed) ?? (() => {});
		changed();
	};
	const watch = await (now as Watchable<Engine | undefined>).watch(ctx);
	take(watch.value);
	watch.start(async (told) => {
		if (told.kind === "value") take(told.value);
	});
	try {
		await untilAborted(ctx);
	} finally {
		unwatch();
		await watch.stop();
	}
}

export function servePeople(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionCommands,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const store = self.get(CommandStore, {});
			const now = self.registry(EngineNow);
			// A start of its own, so a page from before a restart reads again.
			const revision = self.writable<number>(Date.now());
			self.onLive((ctx) => follow(now, session, revision, ctx));
			const accessTo = async (machine: MachineId, ctx: Ctx): Promise<Access> =>
				machineAccess(caller, await machineAnswer(things, session as string as WorkspaceId, machine, caller, ctx));
			const usable = async (id: CommandId, ctx: Ctx) => {
				const engine = engineOf(now.value);
				await checkUse(things, session, (await engine.get(session, id)).machine, caller, ctx);
				ctx.abortSignal?.throwIfAborted();
				return engine;
			};
			return {
				revision: self.derive([revision], ([value]) => value),
				list: async (_args, ctx) => {
					const rows = await store.ofSession({ session }, ctx);
					const access = new Map<MachineId, Access>();
					for (const { machine } of rows)
						if (!access.has(machine)) access.set(machine, await accessTo(machine, ctx));
					const seen = rows.filter(({ machine }) => access.get(machine) !== "none");
					const commands = seen.map((row) => rowOf(row, access.get(row.machine)!, now.value));
					const waiting = [];
					for (const { call, command, startedAt, location } of now.value?.callsOf(session) ?? [])
						if ((await accessTo(location.machine as MachineId, ctx)) === "use")
							waiting.push({ call, command, startedAt });
					return {
						commands: [...commands.filter((row) => row.running), ...commands.filter((row) => !row.running)],
						waiting,
					};
				},
				move: async ({ call }, ctx) => {
					const engine = engineOf(now.value);
					const at = engine.callsOf(session).find((each) => each.call === call)?.location.machine;
					if (at !== undefined) await checkUse(things, session, at as MachineId, caller, ctx);
					ctx.abortSignal?.throwIfAborted();
					return { id: (await engine.move(session, call)).id };
				},
				output: async ({ id }, ctx) => {
					const engine = engineOf(now.value);
					const { machine } = await engine.get(session, id);
					// Said as if it weren't there: whoever may not see the machine learns nothing of it.
					if ((await accessTo(machine, ctx)) === "none") throw noCommand(id);
					const { text, isCut } = await engine.printed(session, id);
					const shown = lastLines(text, Number.MAX_SAFE_INTEGER, SHOWN);
					return { text: shown.text, isCut: isCut || shown.isCut };
				},
				stop: async ({ id }, ctx) => {
					await (await usable(id, ctx)).stop(session, id, "person");
					return null;
				},
				restart: async ({ id }, ctx) => {
					await (await usable(id, ctx)).restart(session, id);
					return null;
				},
				remove: async ({ id }, ctx) => {
					await (await usable(id, ctx)).remove(session, id);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
	host.serve(
		MachineCommands,
		({ machine }, _principal, _admitted, self) => {
			const now = self.registry(EngineNow);
			const revision = self.writable<number>(Date.now());
			self.onLive((ctx) => follow(now, "", revision, ctx));
			return {
				revision: self.derive([revision], ([value]) => value),
				list: async () => ({
					commands: engineOf(now.value)
						.runningOn(machine)
						.map((row) => rowOf(row, "use", now.value)),
				}),
				stop: async ({ session, id }) => {
					const engine = engineOf(now.value);
					if (!engine.runningOn(machine).some((row) => row.session === session && row.id === id))
						throw forbidden("shell: it doesn't run on this machine");
					await engine.stop(session, id, "person");
					return null;
				},
			};
		},
		{ admit: admitUser },
	);
	host.serve(Running, (_params, self) => {
		const now = self.registry(EngineNow);
		return { among: ({ sessions }, ctx) => engineOf(now.value).among(sessions, ctx) };
	});
}

function rowOf(row: CommandRecord, access: Access, engine: Engine | undefined): CommandRow {
	const { session, id, command, folder, running, why, exit, machine, startedAt, endedAt } = row;
	const named = engine?.shellAt(session, id);
	const shell = named === undefined ? null : { name: named.name, host: named.host, busy: named.busy };
	const isAway = engine?.isAway(session, id) ?? false;
	return {
		session,
		id,
		command,
		folder,
		running,
		why,
		exitCode: exitOf(exit),
		machine,
		startedAt,
		endedAt,
		isAway,
		shell,
		access,
	};
}
