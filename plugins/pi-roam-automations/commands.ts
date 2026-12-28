// Runs the command of an automation, and one that a person tries from the form. Each runs in a terminal its machine keeps
// (`MachineHost.terminals`), marked with whose it is: so it is found again after a restart of Pi, and never started
// twice. That terminal is closed whatever comes, which ends all that runs in it. A time limit ends it from here, and a
// second one in the terminal itself does where Pi is off by then.

import {
	type Context,
	type Ctx,
	type PiRoamPrincipal,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { placedFolder, type RemoteTerminal, Things } from "@earendil-works/pi-roam/v1/server";
import {
	type KeptTerminals,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { plain, type Ran, type Unrun } from "./checks.ts";
import { automationsPlugin } from "./plugin.ts";
import type { StoredCommand } from "./store.ts";

/** The most a command may print, in bytes: all of it is compared and searched. The machine keeps 4 MiB. */
export const PRINTED_MAX = 2_000_000;

/** How long a machine has to answer, and a connection that broke off to come back, in ms. */
const REACH = 30_000;
const BACK = 60_000;
const AGAIN = 2_000;
/** How long the last of an output may take once its command was ended, in ms. */
const LAST = 5_000;
/** How often it is asked whether anybody still wants the result, in ms. */
const LOOK = 1_000;
/** So much later than from here the terminal itself ends the command, in seconds. */
const LATER = 10;

/** Wide, so that few programs fold their lines. */
const SIZE = { cols: 200, rows: 50 };
/** Nobody watches: no colours, no pager that waits for a key, no question about a password. */
const PLAIN_ENV = { TERM: "dumb", NO_COLOR: "1", PAGER: "cat", GIT_PAGER: "cat", GIT_TERMINAL_PROMPT: "0" };

/**
 * Runs `$1` in the shell Pi's own bash tool takes, with nothing to read. What ends it after `$2` seconds is no child of
 * the command's, but in its process group.
 */
const RUN = [
	"stty -echo -onlcr 2>/dev/null",
	'( ( exec </dev/null >/dev/null 2>&1; sleep "$2"; kill -KILL 0 ) & )',
	'if command -v bash >/dev/null 2>&1; then exec bash -c "$1" </dev/null; fi',
	'exec sh -c "$1" </dev/null',
].join("\n");

const KILLED = 137;

export type Asked = {
	/** Whose it is: a run, or one that is tried. */
	readonly id: string;
	readonly command: StoredCommand;
	/** The place its machine is reached through. */
	readonly at: WorkspaceId;
	readonly startedAt: number;
	/** Started before Pi was: it is only looked for. */
	readonly again: boolean;
	/** Whether it runs on when `context` ends, for `again`. */
	readonly outlives: boolean;
	/** Whether anybody waits for it still. */
	readonly isWanted: () => Promise<boolean>;
};

/** What of the server this needs. */
export type On = {
	readonly keep: () => MachineKeep;
	readonly asServer: <T>(act: (root: Ctx<PiRoamPrincipal>) => Promise<T>) => Promise<T>;
	/** Whether the command of `id` is one that is waited for; any other found on the machine is ended. */
	readonly isLive: (id: string) => Promise<boolean>;
};

/** What came of it, `undefined` where nobody wants it any more; `close`, once that is stored, ends what is left of it. */
type Came = { readonly ran: Ran | undefined; readonly close: () => Promise<void> };

const not = (why: Unrun, detail = ""): Ran => ({ kind: "not", why, detail: detail.slice(0, 500) });

/** Runs `asked`, or finds it again, and waits for its end. */
export async function runCommand(on: On, asked: Asked, context: Context): Promise<Came> {
	const running = new Running(on, asked, context);
	try {
		return { ran: await running.whole(), close: () => running.close() };
	} catch (error) {
		if (asked.outlives && context.abortSignal?.aborted === true) running.leave();
		else await running.close();
		throw error;
	}
}

class Running {
	readonly #on: On;
	readonly #asked: Asked;
	readonly #context: Context;
	readonly #printed = new Printed();
	#scope = "";
	#remote: RemoteTerminal | undefined;
	/** Its terminal's id on the machine, `""` until it has one. */
	#kept = "";

	constructor(on: On, asked: Asked, context: Context) {
		this.#on = on;
		this.#asked = asked;
		this.#context = context;
	}

	async whole(): Promise<Ran | undefined> {
		return (await this.#begin()) ?? this.#follow();
	}

	/** Ends the program and all that runs with it. One that can't be reached now ends by itself, or before the next. */
	async close(): Promise<void> {
		if (this.#kept !== "") {
			const kept = this.#kept;
			this.#kept = "";
			await this.#reach()
				.then((host) => host?.terminals && within(host.terminals.close(this.#scope, kept)))
				.catch(() => undefined);
		}
		this.leave();
	}

	/** Lets go of it; the program runs on. */
	leave(): void {
		this.#remote?.detach();
		this.#remote = undefined;
	}

	/** Its machine, as the server reaches it: asked before is whether the person may. Not under the caller's context. */
	#reach(): Promise<MachineHost | undefined> {
		const { at, command } = this.#asked;
		return within(
			this.#on.asServer(async (root) => {
				const things = await root.get(Things, {});
				this.#scope ||= `${automationsPlugin.id("checks")}:${await things.pi({}, root)}`;
				return reachMachine(things, this.#on.keep(), at, command.location.machine, root);
			}),
		);
	}

	/** Has it run and followed; answers why that can't be. */
	async #begin(): Promise<Ran | undefined> {
		const { again, command, id } = this.#asked;
		let host: MachineHost | undefined;
		try {
			host = await this.#reach();
		} catch (error) {
			return not("away", wordsOf(error));
		}
		if (host === undefined) return not("away");
		const { terminals } = host;
		if (terminals === undefined || host.platform === "windows") return not("noKeeping");
		try {
			if (again) {
				const mine = (await within(terminals.list(this.#scope))).find(({ tag }) => idIn(tag) === id);
				if (mine === undefined) return not("checkLost");
				this.#kept = mine.id;
				await this.#attach(terminals);
				return undefined;
			}
			await this.#sweep(terminals);
			const folder = await placedFolder(host.env, command.location.folder, this.#context);
			if (!folder.ok) return not("noFolder", command.location.folder);
			this.#context.abortSignal?.throwIfAborted();
			this.#remote = await within(
				terminals.open({
					cwd: folder.value,
					argv: ["/bin/sh", "-c", RUN, "pi-check", command.line, String(command.seconds + LATER)],
					env: PLAIN_ENV,
					...SIZE,
					keep: { scope: this.#scope, tag: { id } },
					onData: this.#printed.add,
				}),
			);
			this.#kept = this.#remote.kept ?? "";
			return undefined;
		} catch (error) {
			this.#context.abortSignal?.throwIfAborted();
			if (codeOf(error) === "not_supported") return not("noKeeping");
			return not(again ? "checkLost" : "notStarted", wordsOf(error));
		}
	}

	/** Ends what is left on the machine of commands nobody waits for: that of a run ended while it was out of reach. */
	async #sweep(terminals: KeptTerminals): Promise<void> {
		for (const { id, tag } of await within(terminals.list(this.#scope)))
			if (!(await this.#on.isLive(idIn(tag)))) await terminals.close(this.#scope, id).catch(() => undefined);
	}

	async #attach(terminals: KeptTerminals): Promise<void> {
		const from = this.#printed.next;
		const onData = this.#printed.add;
		this.#remote = await within(terminals.attach({ scope: this.#scope, id: this.#kept, from, onData }));
	}

	async #follow(): Promise<Ran | undefined> {
		const { command, isWanted, startedAt } = this.#asked;
		const end = startedAt + command.seconds * 1_000;
		for (;;) {
			const exited = this.#remote!.exited;
			const came = await this.#next(exited, Math.min(LOOK, end - Date.now()));
			if (this.#printed.isFull) return not("tooMuch");
			// Killed by its own terminal, as Pi was off when its time was up.
			if (came.kind === "exit") return this.#ran(came.code === KILLED && Date.now() >= end ? null : came.code);
			if (came.kind === "lost") {
				if (codeOf(came.error) !== "ECONNRESET" && (await this.#again(end + BACK))) continue;
				return not("checkLost", wordsOf(came.error));
			}
			if (!(await isWanted())) return undefined;
			if (Date.now() < end) continue;
			const host = await this.#reach().catch(() => undefined);
			await host?.terminals?.close(this.#scope, this.#kept).catch(() => undefined);
			// What it printed last is on its way.
			await this.#next(exited, LAST);
			return this.#printed.isFull ? not("tooMuch") : this.#ran(null);
		}
	}

	#ran(exit: number | null): Ran {
		const { command, startedAt } = this.#asked;
		const seconds = Math.min(command.seconds, Math.max(0, Math.round((Date.now() - startedAt) / 1_000)));
		return { kind: "ran", result: { exit, timedOut: exit === null, seconds }, output: plain(this.#printed.text()) };
	}

	/** Follows it again, from where its output stopped here, once its machine is back; `false`: it isn't until `end`. */
	async #again(end: number): Promise<boolean> {
		while (Date.now() < end) {
			await this.#next(NEVER, AGAIN);
			try {
				const terminals = (await this.#reach())?.terminals;
				if (terminals === undefined) continue;
				await this.#attach(terminals);
				return true;
			} catch (error) {
				if (codeOf(error) === "ENOENT") return false;
			}
		}
		return false;
	}

	/** Waits for the end of a program, too much output, or `ms`; rejects when the context ends. */
	async #next(exited: Promise<number>, ms: number): Promise<Next> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const time = new Promise<Next>((done) => {
			timer = setTimeout(() => done({ kind: "time" }), Math.max(0, ms));
		});
		const end = exited.then(
			(code): Next => ({ kind: "exit", code }),
			(error: unknown): Next => ({ kind: "lost", error }),
		);
		const full = this.#printed.full.then((): Next => ({ kind: "time" }));
		try {
			return await Promise.race([end, full, time, untilAborted(this.#context).then((): Next => ({ kind: "time" }))]);
		} finally {
			clearTimeout(timer);
			this.#context.abortSignal?.throwIfAborted();
		}
	}
}

type Next =
	| { readonly kind: "exit"; readonly code: number }
	| { readonly kind: "lost"; readonly error: unknown }
	| { readonly kind: "time" };

const NEVER = new Promise<number>(() => {});

/** What a program printed, whole: one that prints more than `PRINTED_MAX`, or whose machine lost some, is `isFull`. */
class Printed {
	readonly #parts: Uint8Array[] = [];
	#next = 0;
	#isFull = false;
	#fill = () => {};
	readonly full = new Promise<void>((done) => {
		this.#fill = done;
	});

	readonly add = (bytes: Uint8Array, offset: number): void => {
		const end = offset + bytes.length;
		if (this.#isFull || end <= this.#next) return;
		if (offset > this.#next || end > PRINTED_MAX) {
			this.#isFull = true;
			this.#parts.length = 0;
			this.#fill();
			return;
		}
		// Copied: a view may hold all of a larger buffer.
		this.#parts.push(bytes.slice(this.#next - offset));
		this.#next = end;
	};

	get next(): number {
		return this.#next;
	}

	get isFull(): boolean {
		return this.#isFull;
	}

	text(): string {
		return Buffer.concat(this.#parts).toString("utf8");
	}
}

function idIn(tag: unknown): string {
	const id = (tag as { readonly id?: unknown } | null)?.id;
	return typeof id === "string" ? id : "";
}

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const codeOf = (error: unknown): string | undefined =>
	typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
		? error.code
		: undefined;

/** `work`, given up after `REACH`: a machine that says nothing holds nobody up. */
async function within<T>(work: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_done, fail) => {
		timer = setTimeout(() => fail(new Error("the machine doesn't answer")), REACH);
	});
	return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
