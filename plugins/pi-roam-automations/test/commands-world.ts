// What the tests of commands share: a real server, and automations that wake a session after a command.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import type { AutomationId, Command } from "../own.ts";
import { clock, eventually, HOUR, MINUTE, testPi, wake } from "./pi.ts";

export type World = Awaited<ReturnType<typeof commandWorld>>;

export async function commandWorld() {
	const pi = await testPi();
	const machine = await pi.asServer(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
	);
	const command = (line: string, more: Partial<Command> = {}): Command => ({
		line,
		location: { machine, folder: pi.folder },
		wakes: "fails",
		text: "",
		seconds: 60,
		...more,
	});
	/** An automation that wakes a session whose agent answers at once. */
	const watcher = async (what: Command, script = ["Looked."], who = pi.owner) => {
		const session = await pi.makeSession("Desk", { model: await pi.model("Desk", script) });
		return { session, id: await pi.make({ target: wake(session), command: what }, who) };
	};
	/** Its time comes, and that run ends. */
	const turn = async (id: AutomationId) => {
		const before = (await pi.row(id)).nextAt;
		clock.forward(HOUR + MINUTE);
		await pi.look();
		return eventually("the end of its run", async () => {
			const row = await pi.row(id);
			return (row.nextAt !== before || row.paused !== "") && row.last?.endedAt !== 0 && row.last;
		});
	};
	const checking = (id: AutomationId) =>
		eventually("its command at work", async () => (await pi.row(id)).last?.state === "checking");
	const file = (name: string) => join(pi.folder, name);
	const read = (name: string) => readFile(file(name), "utf8").catch(() => "");
	const written = (name: string) => eventually(name, () => read(name));
	const isGone = (pid: string) =>
		eventually(`the end of ${pid}`, async () => {
			try {
				process.kill(Number(pid), 0);
				return false;
			} catch {
				return true;
			}
		});
	const stored = async (id: AutomationId) => pi.store((store, ctx) => store.runsOf({ automation: id }, ctx));
	const change = (id: AutomationId, more: object, who = pi.owner) =>
		pi.onMine(who, async (mine, ctx) => mine.change({ automation: id, ...more }, ctx));
	/** What was said in `session`, as one text. */
	const said = async (session: SessionId) => (await pi.transcript(session)).replaceAll("\\\\", "\\");

	return { pi, machine, command, watcher, turn, checking, file, read, written, isGone, stored, change, said };
}
