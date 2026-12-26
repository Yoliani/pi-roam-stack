// A session's commands for its own agents. Whatever uses the machine is checked against the agents' right to work there
// at that call; stopping one of their commands never is.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { admitOwnWorker, checkUse } from "./access.ts";
import { EngineNow, engineOf } from "./engine.ts";
import { lastLines, READ_CHARACTERS } from "./output.ts";
import { type AgentCommand, AgentShell, type CommandId } from "./own.ts";
import { canSend } from "./shell-lines.ts";
import { type CommandRecord, CommandStore, isShell } from "./store.ts";

export function serveAgents(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AgentShell,
		({ session }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const store = self.get(CommandStore, {});
			const now = self.registry(EngineNow);
			const agents: Caller = { kind: "agent", session };
			const usable = async (id: CommandId, ctx: Ctx) => {
				const row = await engineOf(now.value).get(session, id);
				await checkUse(things, session, row.machine, agents, ctx);
				return row;
			};
			const read = async (id: CommandId, lines: number, conversation: ConversationKey) => {
				const engine = engineOf(now.value);
				const row = await engine.get(session, id);
				const { text, isCut } = await engine.printed(session, id);
				// The one that started it needs no message now.
				if (!row.running && row.conversation === conversation) await engine.known(row);
				const shown = lastLines(text, lines, READ_CHARACTERS);
				return { ...agentRow(row), output: shown.text, isCut: isCut || shown.isCut };
			};
			return {
				start: async ({ location, commands, tells, conversation }, ctx) => {
					// Cast: checked against the machines there right away.
					await checkUse(things, session, location.machine as MachineId, agents, ctx);
					if (commands.some((command) => command.includes("\0"))) throw forbidden("shell: a command holds no NUL");
					ctx.abortSignal?.throwIfAborted();
					const started = await engineOf(now.value).start({ session, location, commands, tells, conversation });
					return { commands: started.map(agentRow) };
				},
				list: async (_args, ctx) => ({
					commands: (await store.ofSession({ session }, ctx)).filter((row) => !isShell(row.id)).map(agentRow),
					shells: engineOf(now.value).shellsOf(session),
				}),
				read: async ({ id, lines, conversation }, ctx) => {
					await usable(id, ctx);
					return read(id, lines, conversation);
				},
				wait: async ({ id, lines, conversation, ms }, ctx) => {
					await usable(id, ctx);
					await engineOf(now.value).waitEnd(session, id, ms, ctx);
					return read(id, lines, conversation);
				},
				write: async ({ id, text, end }, ctx) => {
					await usable(id, ctx);
					engineOf(now.value).write(session, id, text, end);
					return null;
				},
				stop: async ({ id }) => agentRow(await engineOf(now.value).stop(session, id, "agent")),
				restart: async ({ id }, ctx) => {
					await usable(id, ctx);
					return agentRow(await engineOf(now.value).restart(session, id));
				},
				open: async ({ location, name, host, conversation }, ctx) => {
					await checkUse(things, session, location.machine as MachineId, agents, ctx);
					ctx.abortSignal?.throwIfAborted();
					return engineOf(now.value).open({ session, location, name, host: host ?? "", conversation });
				},
				send: async ({ name, command, ms }, ctx) => {
					if (!canSend(command)) throw invalid("args", "shell: a command holds no NUL, RS or US character");
					const engine = engineOf(now.value);
					await checkUse(things, session, engine.rowOfShell(session, name).machine, agents, ctx);
					ctx.abortSignal?.throwIfAborted();
					return engine.send(session, name, command, ms, ctx);
				},
				look: async ({ name, n, ms, leaves, conversation }, ctx) => {
					const engine = engineOf(now.value);
					const { machine } = engine.rowOfShell(session, name);
					await checkUse(things, session, machine, agents, ctx);
					if (leaves) await engine.leave(session, name, n, conversation);
					return engine.look(session, name, n, ms, ctx);
				},
				interrupt: async ({ name, n }) => {
					engineOf(now.value).interrupt(session, name, n);
					return null;
				},
				report: (told) => engineOf(now.value).report(session, told),
				close: async ({ name }) => {
					const engine = engineOf(now.value);
					await engine.stop(session, engine.rowOfShell(session, name).id, "agent");
					return null;
				},
			};
		},
		{ admit: admitOwnWorker },
	);
}

export const exitOf = (exit: string): number | null => (exit === "" ? null : Number(exit));

function agentRow({ id, command, folder, running, why, exit, startedAt, endedAt }: CommandRecord): AgentCommand {
	const seconds = Math.max(0, Math.round(((running ? Date.now() : endedAt) - startedAt) / 1_000));
	return { id, command, folder, running, why, exitCode: exitOf(exit), seconds };
}
