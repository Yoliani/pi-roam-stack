// What runs the commands. Each runs in a terminal that its machine keeps (`MachineHost.terminals`), so it outlives a
// reload of this plugin, a restart of Pi and a lost connection: the engine then attaches to it again, from where its
// output stopped. Once a command ended, the end of its output is stored and its terminal closed, which also ends what it
// left behind. With its session archived or removed, it is stopped.

import { randomBytes } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	contribute,
	epochNow,
	epochOf,
	type FacetHost,
	idOf,
	invalid,
	isChordError,
	type KindName,
	type PiRoamPrincipal,
	type Reference,
	type RegistryValue,
	reportError,
	type SessionId,
	until,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	placedFolder,
	type RemoteTerminal,
	ServerRuntime,
	SessionAccess,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	type KeptTerminals,
	MachineConnections,
	type MachineKeep,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { onWorker } from "./control.ts";
import { messages } from "./messages.ts";
import { lastLines, Output, READ_CHARACTERS } from "./output.ts";
import {
	type AgentNamed,
	BashCalls,
	type CommandId,
	LINES_MAX,
	type Reply,
	type Report,
	type RunningCall,
	type Sent,
	ToldEntry,
	type Why,
} from "./own.ts";
import { shellPlugin } from "./plugin.ts";
import { driver, Listener, lineFor, quoted, type Said } from "./shell-lines.ts";
import {
	type CommandRecord,
	CommandStore,
	hasEnded,
	isCommand,
	isMoved,
	isShell,
	noCommand,
	type ShellRecord,
} from "./store.ts";
import { toldText } from "./told.ts";

/** The engine while it lives; `undefined` as the plugin reloads. */
export const EngineNow = shellPlugin.registry<Engine | undefined, Engine | undefined>("engine-now", { version: 1 });
const EngineObject = shellPlugin.local("engine", { version: 1, params: {}, members: {} });

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(EngineNow, { compose: (table) => table[0]?.value });
	host.serve(EngineObject, (_params, self) => {
		const now = self.writable<Engine | undefined>(undefined);
		self.contribute(EngineNow, now);
		const engine = new Engine(
			self.get(CommandStore, {}),
			self.get(Things, {}),
			self.registry(MachineConnections),
			self.registry(ServerRuntime),
		);
		self.onLive(async (ctx) => {
			ctx.abortSignal?.addEventListener("abort", () => engine.end(), { once: true });
			await engine.begin(ctx);
			now.set(engine);
			await untilAborted(ctx);
		});
		return {};
	});
	contribute(host, shellPlugin.id("engine-held"), (self) => void self.get(EngineObject, {}));
}

export function engineOf(now: Engine | undefined): Engine {
	if (now !== undefined) return now;
	throw invalid("args", "shell: the plugin is just starting; try again in a moment", {
		message: messages.message("starting"),
	});
}

/** A command that runs. */
type Live = {
	row: CommandRecord;
	out: Output;
	remote?: RemoteTerminal | undefined;
	/** Who had it stopped, once somebody did. */
	stoppedBy?: Why | undefined;
	isOver: boolean;
	retry?: ReturnType<typeof setTimeout> | undefined;
	delay: number;
	readonly waiters: Set<() => void>;
	readonly shell?: LiveShell | undefined;
	/** Of a moved `bash` call: when its worker last told of it, and how much it printed as far as that is here. */
	readonly moved?: { heardAt: number; printed: number } | undefined;
};

/** What a named shell's own words told of it so far. */
type LiveShell = {
	readonly record: ShellRecord;
	readonly listener: Listener;
	/** `unknown` until it said something: then it is ready, or runs a command. */
	state: "unknown" | "ready" | "busy";
	folder: string;
	/** The number of its newest command, and that command. */
	n: number;
	now?: { readonly n: number; readonly command: string; readonly out: Output; readonly at: number } | undefined;
	last?: { readonly n: number; readonly sent: Sent } | undefined;
	/** The number of the command its sender waits for no more. */
	left: number;
	/** What is stored of those that ended, one after another. */
	storing: Promise<void>;
};

/** How long a command has to end by itself once it was interrupted, and then to be gone, in ms. */
const GRACE = 2_000;
const GONE = 5_000;
const RETRY_FIRST = 1_000;
const RETRY_MAX = 30_000;
/** How long a worker may say nothing of a moved command until that counts as lost with it, in ms. */
const SILENCE = 60_000;
const LOOK_EVERY = 10_000;
/** How long the worker of an archived session is asked to end one: the end of the worker does too. */
const ARCHIVED_WAIT = 3_000;
/** Commands that end together are told of together. */
const TELL_AFTER = 1_500;
const TELL_AGAIN = 60_000;
const TELL_TRIES = 10;
/** How often output alone has a page read again, in ms. */
const OUTPUT_EVERY = 1_000;

/** Wide, so that few programs fold their lines. */
const SIZE = { cols: 200, rows: 50 };

/** Nothing here is for a screen: no colours, no pager that waits for a key, no question about a password. */
const PLAIN_ENV = {
	TERM: "dumb",
	NO_COLOR: "1",
	PAGER: "cat",
	GIT_PAGER: "cat",
	GIT_TERMINAL_PROMPT: "0",
};

/** Runs `$1` in the shell Pi's own bash tool takes, with nothing it is sent printed back. */
const RUN =
	'stty -echo -onlcr 2>/dev/null; if command -v bash >/dev/null 2>&1; then exec bash -c "$1"; fi; exec sh -c "$1"';

/** The same for a named shell, which takes bash's own way of speaking. */
const RUN_SHELL =
	'if command -v bash >/dev/null 2>&1; then exec bash -c "$1"; fi; echo "There is no bash here" >&2; exit 127';

/**
 * ssh with the settings of whoever Pi runs as on that machine: it asks for nothing (`BatchMode`), so a password or an
 * unknown host ends it. With a terminal there too: what it runs ends with the connection, and an interrupt reaches it.
 */
const ssh = (host: string, program: string) => [
	"ssh",
	"-tt",
	"-e",
	"none",
	"-o",
	"BatchMode=yes",
	"--",
	host,
	`exec bash -c ${quoted(program)}`,
];

/** How long a shell has to say that it is ready, in ms. */
const OPENS_WITHIN = 20_000;

const BEGUN = Symbol.for("edgardo.shell.begun");
/** Whether server `host` never had an engine before: this Pi started, and didn't only load the plugin anew. */
function isFirstOn(host: object): boolean {
	const shared = globalThis as { [BEGUN]?: WeakSet<object> };
	shared[BEGUN] ??= new WeakSet();
	const isFirst = !shared[BEGUN].has(host);
	shared[BEGUN].add(host);
	return isFirst;
}

const keyOf = (session: string, id: string) => `${session} ${id}`;

type Tag = { readonly session: string; readonly id: string; readonly start: number };
const isTagOf = (tag: unknown, { session, id, start }: CommandRecord): boolean => {
	const of = tag as Partial<Tag> | null;
	return typeof of === "object" && of?.session === session && of.id === id && of.start === start;
};

const codeOf = (error: unknown): string | undefined =>
	typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
		? error.code
		: undefined;

export type Start = {
	readonly session: SessionId;
	readonly location: LocationInput;
	readonly commands: readonly string[];
	readonly conversation: ConversationKey;
	readonly tells: boolean;
};

export type Opening = {
	readonly session: SessionId;
	readonly location: LocationInput;
	readonly name: string;
	/** `""`: a shell on the machine itself. */
	readonly host: string;
	readonly conversation: ConversationKey;
};

export class Engine {
	readonly #store: Reference<typeof CommandStore>;
	readonly #things: Reference<typeof Things>;
	readonly #keep: RegistryValue<MachineKeep>;
	readonly #runtime: RegistryValue<ServerRuntime>;
	readonly #live = new Map<string, Live>();
	/** The sessions followed until they are archived, each with the end of that. */
	readonly #followed = new Map<SessionId, AbortController>();
	readonly #watchers = new Map<string, Set<() => void>>();
	readonly #pauses = new Map<SessionId, { timer: ReturnType<typeof setTimeout>; isDue: boolean }>();
	readonly #tellers = new Map<SessionId, { timer: ReturnType<typeof setTimeout> | undefined; tries: number }>();
	/** The `bash` calls each session's agents wait for, and when that was told. */
	readonly #calls = new Map<SessionId, { readonly calls: readonly RunningCall[]; at: number }>();
	#looking: ReturnType<typeof setInterval> | undefined;
	#scope = "";
	#ctx: Ctx | undefined;
	#isEnded = false;

	constructor(
		store: Reference<typeof CommandStore>,
		things: Reference<typeof Things>,
		keep: RegistryValue<MachineKeep>,
		runtime: RegistryValue<ServerRuntime>,
	) {
		this.#store = store;
		this.#things = things;
		this.#keep = keep;
		this.#runtime = runtime;
	}

	/** Takes up what ran before, under `ctx`, the engine's life. */
	async begin(ctx: Ctx): Promise<void> {
		this.#ctx = ctx;
		this.#scope = `${shellPlugin.id("kept")}:${await this.#things.pi({}, ctx)}`;
		const isFirst = isFirstOn(this.#runtime.value.host);
		for (const row of await this.#store.held({}, ctx)) {
			if (row.running && isMoved(row.id)) {
				const live = this.#hold(row);
				// Workers end with the Pi that started them; after a mere reload of the plugin its worker tells of it soon.
				if (isFirst) this.#background("ending a moved command", this.#finish(live, "restarted", ""));
			} else if (row.running) {
				const shell = isShell(row.id) ? await this.#store.shell({ session: row.session, id: row.id }, ctx) : null;
				this.#background("reaching a command again", this.#attach(this.#hold(row, shell ?? undefined)));
			} else this.#background("closing an ended command", this.#let(row));
		}
		this.#looking = setInterval(() => this.#lookForSilent(), LOOK_EVERY);
		for (const session of new Set((await this.#store.due({}, ctx)).map((row) => row.session)))
			this.#tellSoon(session);
	}

	/** Lets go of everything; the commands run on. */
	end(): void {
		this.#isEnded = true;
		clearInterval(this.#looking);
		for (const live of this.#live.values()) {
			clearTimeout(live.retry);
			live.remote?.detach();
			this.#wake(live);
		}
		for (const { timer } of this.#pauses.values()) clearTimeout(timer);
		for (const { timer } of this.#tellers.values()) clearTimeout(timer);
		for (const watch of this.#followed.values()) watch.abort();
	}

	/** Calls `changed` with each change in `session`, or in any (`""`), until the answer is called. */
	watch(session: SessionId | "", changed: () => void): () => void {
		const own = this.#watchers.get(session) ?? new Set();
		this.#watchers.set(session, own.add(changed));
		return () => {
			own.delete(changed);
			if (own.size === 0 && this.#watchers.get(session) === own) this.#watchers.delete(session);
		};
	}

	/** The `bash` calls that agents of `session` wait for. */
	callsOf(session: SessionId): readonly RunningCall[] {
		return this.#calls.get(session)?.calls ?? [];
	}

	/** Takes in what the worker of `session` tells of its `bash` calls. */
	async report(session: SessionId, { calls, moved }: Report): Promise<Reply> {
		const now = Date.now();
		const before = this.#calls.get(session)?.calls ?? [];
		if (calls.length === 0) this.#calls.delete(session);
		else this.#calls.set(session, { calls, at: now });
		if (before.length !== calls.length || before.some(({ call }, index) => call !== calls[index]?.call))
			this.#changed(session);
		const reply = { again: [] as CommandId[], gone: [] as CommandId[] };
		for (const { id, at, text, isWhole, ending } of moved) {
			const live = this.#live.get(keyOf(session, id));
			if (live?.moved === undefined) {
				if (ending === null) reply.gone.push(id);
				continue;
			}
			live.moved.heardAt = now;
			if (isWhole) {
				live.out = new Output();
				if (at > 0) live.out.cutBefore();
			} else if (at !== live.moved.printed) {
				reply.again.push(id);
				continue;
			}
			live.out.add(text);
			live.moved.printed = at + text.length;
			if (text !== "") this.#changedSoon(session);
			if (ending === null) continue;
			if (ending.note !== "")
				live.out.add(`${live.out.text === "" || live.out.text.endsWith("\n") ? "" : "\n"}${ending.note}\n`);
			await this.#finish(live, ending.exit === "" && ending.note === "" ? "lost" : "", ending.exit);
		}
		return reply;
	}

	/** Has the call `call` that an agent waits for go on in the background. */
	async move(session: SessionId, call: string): Promise<CommandRecord> {
		const ctx = this.#own();
		const found = this.callsOf(session).find((each) => each.call === call);
		if (found === undefined) throw callOver();
		const { command, conversation, startedAt } = found;
		const machine = found.location.machine as MachineId;
		const machineKind = await this.#kindOf(session, machine, ctx);
		const row = await this.#store.addMoved(
			{ session, command, machine, machineKind, folder: found.location.folder, conversation, startedAt },
			ctx,
		);
		const live = this.#hold(row);
		let isMoved = false;
		try {
			isMoved = await this.#onCalls(session, (calls, root) => calls.move({ call, id: row.id as CommandId }, root));
		} catch (error) {
			// Whether it goes on isn't known: its worker's next word says, or its silence.
			reportError("shell: moving a command", error, BACKGROUND_CONTEXT);
			throw unreachable(error);
		}
		if (!isMoved) {
			live.isOver = true;
			this.#live.delete(keyOf(session, row.id));
			this.#followOn(session);
			await this.#store.unmove({ session, id: row.id }, ctx);
			throw callOver();
		}
		// Nobody waits for it any more; its worker says so too, a moment later.
		const now = this.#calls.get(session);
		if (now !== undefined)
			this.#calls.set(session, { ...now, calls: now.calls.filter((each) => each.call !== call) });
		this.#changed(session);
		return row;
	}

	#onCalls<T>(
		session: SessionId,
		act: (calls: Reference<typeof BashCalls>, root: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T> {
		return onWorker(this.#runtime.value.host, BashCalls, { session }, this.#own(), act);
	}

	/** Ends what a worker went silent about: with a worker that is gone, so is what it ran. */
	#lookForSilent(): void {
		const since = Date.now() - SILENCE;
		for (const [session, { at }] of this.#calls)
			if (at < since) {
				this.#calls.delete(session);
				this.#changed(session);
			}
		for (const live of [...this.#live.values()])
			if (live.moved !== undefined && live.moved.heardAt < since)
				this.#background("ending a moved command", this.#finish(live, "lost", ""));
	}

	/** Whether command `id` runs on a machine that can't be asked now. */
	isAway(session: SessionId, id: CommandId): boolean {
		const live = this.#live.get(keyOf(session, id));
		return live !== undefined && live.remote === undefined && live.retry !== undefined;
	}

	/** Starts `commands` side by side; one that can't start is answered as ended, and if none can, that is refused. */
	async start({ session, location, commands, conversation, tells }: Start): Promise<CommandRecord[]> {
		const ctx = this.#own();
		const { terminals, where } = await this.#placed(session, location, ctx);
		const rows = await this.#store.add(
			{ session, commands: [...commands], ...where, conversation, tells, now: epochNow() },
			ctx,
		);
		const failed: unknown[] = [];
		for (const row of rows) await this.#launch(row, terminals).catch((error) => failed.push(error));
		this.#changed(session);
		if (failed.length === rows.length) throw failed[0];
		return Promise.all(rows.map((row) => this.get(session, row.id)));
	}

	/** Where `location` is, on a machine that keeps terminals. */
	async #placed(session: SessionId, location: LocationInput, ctx: Ctx) {
		const machineKind = await this.#kindOf(session, location.machine, ctx);
		const host = await this.#reach(location.machine, machineKind, ctx);
		if (host.terminals === undefined || host.platform === "windows") throw noKeeping();
		const folder = await placedFolder(host.env, location.folder, ctx);
		if (!folder.ok)
			throw invalid("args", `shell: the folder ${location.folder} can't be used: ${folder.error.message}`, {
				message: messages.message("noFolder", location.folder),
			});
		const where = { machine: location.machine as MachineId, machineKind, folder: folder.value };
		return { terminals: host.terminals, where };
	}

	async get(session: SessionId, id: CommandId): Promise<CommandRecord> {
		const row = this.#live.get(keyOf(session, id))?.row ?? (await this.#store.get({ session, id }, this.#own()));
		if (row === null) throw noCommand(id);
		return row;
	}

	/** What command `id` printed, as far as it is kept. */
	async printed(session: SessionId, id: CommandId): Promise<{ readonly text: string; readonly isCut: boolean }> {
		const live = this.#live.get(keyOf(session, id));
		if (live !== undefined) return { text: live.out.text, isCut: live.out.isCut };
		return this.#store.printed({ session, id }, this.#own());
	}

	/** Its agents have read how it ended. */
	async known(row: CommandRecord): Promise<void> {
		await this.#store.known({ session: row.session, id: row.id }, this.#own());
	}

	/** Waits until command `id` ended, for at most `ms`. */
	async waitEnd(session: SessionId, id: CommandId, ms: number, context: Context): Promise<void> {
		const live = this.#live.get(keyOf(session, id));
		if (live === undefined) return;
		await this.#over(live, ms, context.abortSignal);
		context.abortSignal?.throwIfAborted();
	}

	/** Sends `text` to what command `id` reads, and with `end` that nothing more comes. */
	write(session: SessionId, id: CommandId, text: string, end: boolean): void {
		const live = this.#live.get(keyOf(session, id));
		if (live === undefined) throw hasEnded(id);
		if (live.shell !== undefined) throw invalid("args", `shell: ${id} is a shell: use send`);
		if (live.moved !== undefined)
			throw invalid("args", `shell: ${id} was started by bash, which gives a command nothing to read`);
		if (live.remote === undefined) throw unreachable();
		// Ctrl+D ends the input where a line begins, and only sends an unfinished one: there it takes a second.
		const last = !end ? "" : text === "" || text.endsWith("\n") ? "\x04" : "\x04\x04";
		live.remote.write(text + last);
	}

	/** Stops command `id`: asked to end first, as Ctrl+C does, then killed with all it started. */
	async stop(session: SessionId, id: CommandId, by: Why): Promise<CommandRecord> {
		const live = this.#live.get(keyOf(session, id));
		if (live !== undefined) await this.#stop(live, by);
		return this.get(session, id);
	}

	/** Starts command `id` again under its name, in its folder; one that runs is stopped first. */
	async restart(session: SessionId, id: CommandId): Promise<CommandRecord> {
		if (isMoved(id)) {
			// It ran in the worker; again, it runs as any other in the background, under a name of its own.
			await this.stop(session, id, "agent");
			const { command, conversation, machine, folder } = await this.get(session, id);
			const location = { machine, folder: folder as LocationInput["folder"] };
			return (await this.start({ session, location, commands: [command], conversation, tells: true }))[0]!;
		}
		if (!isCommand(id)) throw invalid("args", `shell: ${id} is of a shell and can't be started again by itself`);
		const ctx = this.#own();
		await this.stop(session, id, "agent");
		const before = await this.get(session, id);
		const { terminals } = await this.#reach(before.machine, before.machineKind, ctx);
		if (terminals === undefined) throw noKeeping();
		if (before.held) await this.#let(before);
		const row = await this.#store.again({ session, id, now: epochNow() }, ctx);
		try {
			await this.#launch(row, terminals);
		} finally {
			this.#changed(session);
		}
		return this.get(session, id);
	}

	async remove(session: SessionId, id: CommandId): Promise<void> {
		await this.#store.remove({ session, id }, this.#own());
		this.#changed(session);
	}

	/** Runs `row`'s program in a new terminal of its machine. */
	async #launch(row: CommandRecord, terminals: KeptTerminals, shell?: ShellRecord): Promise<Live> {
		const live = this.#hold(row, shell);
		const { session, id, start } = row;
		let remote: RemoteTerminal;
		try {
			const tag: Tag = { session, id, start };
			remote = await terminals.open({
				cwd: row.folder,
				argv:
					shell === undefined
						? ["/bin/sh", "-c", RUN, "pi-shell", row.command]
						: shell.host === ""
							? ["/bin/sh", "-c", RUN_SHELL, "pi-shell", driver(shell.token)]
							: ssh(shell.host, driver(shell.token)),
				env: PLAIN_ENV,
				...SIZE,
				keep: { scope: this.#scope, tag },
				onData: (bytes, offset) => this.#printedMore(live, bytes, offset),
			});
		} catch (error) {
			live.out.add(error instanceof Error ? error.message : String(error));
			await this.#finish(live, "notStarted", "");
			throw codeOf(error) === "not_supported" ? noKeeping() : notStarted(error);
		}
		live.remote = remote;
		live.row = { ...live.row, kept: remote.kept ?? "" };
		// Followed before it is stored: whatever fails now, the program is seen and can be stopped.
		this.#follow(live, remote);
		await this.#store.setKept({ session, id, start, kept: live.row.kept }, this.#own());
		return live;
	}

	/** Attaches to the terminal `live` runs in, from where its output stopped here. */
	async #attach(live: Live): Promise<void> {
		if (this.#isEnded || live.isOver) return;
		live.retry = undefined;
		const { row } = live;
		try {
			const { terminals } = await this.#reach(row.machine, row.machineKind, this.#own());
			if (terminals === undefined) return this.#later(live);
			if (row.kept === "") {
				const mine = (await terminals.list(this.#scope)).find(({ tag }) => isTagOf(tag, row));
				if (mine === undefined) return await this.#finish(live, "lost", "");
				live.row = { ...row, kept: mine.id };
				await this.#store.setKept(
					{ session: row.session, id: row.id, start: row.start, kept: mine.id },
					this.#own(),
				);
			}
			const remote = await terminals.attach({
				scope: this.#scope,
				id: live.row.kept,
				from: live.out.next,
				onData: (bytes, offset) => this.#printedMore(live, bytes, offset),
			});
			if (this.#isEnded || live.isOver) return remote.detach();
			live.remote = remote;
			live.delay = RETRY_FIRST;
			this.#follow(live, remote);
			this.#changed(row.session);
		} catch (error) {
			if (this.#isEnded || live.isOver) return;
			if (codeOf(error) === "ENOENT") return this.#finish(live, "lost", "");
			this.#later(live);
		}
	}

	#later(live: Live): void {
		if (this.#isEnded || live.isOver) return;
		const { delay } = live;
		live.delay = Math.min(RETRY_MAX, delay * 2);
		live.retry = setTimeout(() => this.#background("reaching a command again", this.#attach(live)), delay);
		this.#changed(live.row.session);
	}

	#follow(live: Live, remote: RemoteTerminal): void {
		remote.exited.then(
			(code) => {
				if (live.remote === remote) this.#background("recording an end", this.#finish(live, "", String(code)));
			},
			(error: unknown) => {
				if (live.remote !== remote || this.#isEnded) return;
				live.remote = undefined;
				if (codeOf(error) === "ECONNRESET") this.#background("recording an end", this.#finish(live, "lost", ""));
				else this.#later(live);
			},
		);
	}

	#printedMore(live: Live, bytes: Uint8Array, offset: number): void {
		if (live.isOver || this.#isEnded) return;
		const text = live.out.decode(bytes, offset);
		if (text === "") return;
		if (live.shell === undefined) live.out.add(text);
		else for (const said of live.shell.listener.take(text)) this.#hear(live, live.shell, said);
		this.#changedSoon(live.row.session);
	}

	/** Takes in what shell `live` says: its commands' output, and where each begins and ends. */
	#hear(live: Live, shell: LiveShell, said: Said): void {
		switch (said.kind) {
			case "text":
				live.out.add(said.text);
				shell.now?.out.add(said.text);
				return;
			case "ready":
				shell.state = "ready";
				shell.folder = said.folder;
				break;
			case "begin":
				shell.state = "busy";
				shell.n = said.n;
				// One that this engine didn't send began at a time nobody noted.
				shell.now ??= { n: said.n, command: said.command, out: new Output(), at: Date.now() };
				live.out.add(`$ ${said.command}\n`);
				break;
			case "end": {
				const { now } = shell;
				shell.state = "ready";
				shell.n = Math.max(shell.n, said.n);
				shell.folder = said.folder;
				shell.now = undefined;
				if (!live.out.text.endsWith("\n")) live.out.add("\n");
				if (now !== undefined && now.n === said.n) this.#sentEnded(live, shell, now, said.exit);
				break;
			}
		}
		this.#wake(live);
		this.#changed(live.row.session);
	}

	/** Command `now` of a shell ended with `exit`; `""`: with its shell. */
	#sentEnded(live: Live, shell: LiveShell, now: NonNullable<LiveShell["now"]>, exit: string): void {
		const { session, id } = live.row;
		shell.last = { n: now.n, sent: sentOf(now, exit === "" ? "closed" : "done", exit, shell.folder) };
		if (shell.left !== now.n) return;
		const ended = {
			session,
			id,
			n: now.n,
			command: now.command,
			startedAt: epochOf(now.at),
			exit,
			printed: now.out.last(),
			now: epochNow(),
		};
		shell.storing = shell.storing.then(async () => {
			if (await this.#store.leftEnded(ended, this.#own())) this.#tellSoon(session);
			this.#changed(session);
		});
		this.#background("recording the end of a sent command", shell.storing);
	}

	/** Opens a named shell and waits until it is ready. */
	async open(opening: Opening): Promise<AgentNamed> {
		const ctx = this.#own();
		const { session, location, name, host, conversation } = opening;
		const { terminals, where } = await this.#placed(session, location, ctx);
		const token = randomBytes(12).toString("hex");
		const { row, shell } = await this.#store.addShell(
			{ session, name, host, token, ...where, conversation, now: epochNow() },
			ctx,
		);
		const live = await this.#launch(row, terminals, shell);
		this.#changed(session);
		const end = Date.now() + OPENS_WITHIN;
		while (live.shell!.state === "unknown" && !live.isOver && Date.now() < end)
			await this.#over(live, end - Date.now());
		if (live.shell!.state !== "unknown" && !live.isOver) return namedOf(live.shell!);
		const why = lastLines(live.out.text, 20, 2_000).text;
		await this.#stop(live, "agent");
		await this.remove(session, row.id);
		throw invalid("args", `shell: ${name} did not open${why === "" ? "" : `:\n${why}`}`);
	}

	#named(session: SessionId, name: string): Live & { readonly shell: LiveShell } {
		for (const live of this.#live.values())
			if (live.row.session === session && live.shell?.record.name === name && !live.isOver)
				return live as Live & { readonly shell: LiveShell };
		throw invalid("args", `shell: no shell named ${name} is open in this session: open it first`);
	}

	/** The row of open shell `name`. */
	rowOfShell(session: SessionId, name: string): CommandRecord {
		return this.#named(session, name).row;
	}

	/** Has shell `name` run `command`, and waits for its end for at most `ms`. */
	async send(session: SessionId, name: string, command: string, ms: number, context: Context): Promise<Sent> {
		const live = this.#named(session, name);
		const { shell } = live;
		if (live.remote === undefined) throw unreachable();
		if (shell.now !== undefined || shell.state !== "ready")
			throw invalid(
				"args",
				`shell: ${name} still runs${shell.now === undefined ? " something" : `: ${shell.now.command.slice(0, 200)}`}. ` +
					"You are told when it ends; or close the shell.",
			);
		const n = shell.n + 1;
		shell.n = n;
		shell.now = { n, command, out: new Output(), at: Date.now() };
		live.remote.write(lineFor(n, command));
		return this.look(session, name, n, ms, context);
	}

	/** How command `n` of shell `name` stands, once it ended or `ms` are over. */
	async look(session: SessionId, name: string, n: number, ms: number, context: Context): Promise<Sent> {
		const live = this.#named(session, name);
		const { shell } = live;
		const end = Date.now() + ms;
		while (shell.now?.n === n && !live.isOver && Date.now() < end && !this.#isEnded) {
			await this.#over(live, end - Date.now(), context.abortSignal);
			context.abortSignal?.throwIfAborted();
		}
		if (shell.now?.n === n) return sentOf(shell.now, "running", "", shell.folder);
		if (shell.last?.n === n) return shell.last.sent;
		throw invalid("args", `shell: ${name} no longer knows how its command ${n} ended; list and read show its output`);
	}

	/** Its sender waits for command `n` no more: conversation `by` is told once it ends. */
	async leave(session: SessionId, name: string, n: number, by: ConversationKey): Promise<void> {
		const live = this.#named(session, name);
		if (live.shell.now?.n !== n) return;
		live.shell.left = n;
		await this.#store.leave({ session, id: live.row.id, n, by }, this.#own());
	}

	interrupt(session: SessionId, name: string, n: number): void {
		const live = this.#named(session, name);
		if (live.shell.now?.n === n) live.remote?.write("\x03");
	}

	shellsOf(session: SessionId): AgentNamed[] {
		return [...this.#live.values()].flatMap((live) =>
			live.row.session === session && live.shell !== undefined && !live.isOver ? [namedOf(live.shell)] : [],
		);
	}

	/** The named shell command `id` is, while it is open. */
	shellAt(session: SessionId, id: CommandId): AgentNamed | undefined {
		const shell = this.#live.get(keyOf(session, id))?.shell;
		return shell === undefined ? undefined : namedOf(shell);
	}

	/** Records the end of `live`, once, and closes its terminal. */
	async #finish(live: Live, why: Why, exit: string): Promise<void> {
		if (live.isOver) return;
		live.isOver = true;
		clearTimeout(live.retry);
		const { session, id, start } = live.row;
		if (live.shell?.now !== undefined) {
			this.#sentEnded(live, live.shell, live.shell.now, "");
			live.shell.now = undefined;
		}
		await live.shell?.storing.catch(() => undefined);
		const end = { session, id, start, why: live.stoppedBy ?? why, exit, printed: live.out.last(), now: epochNow() };
		const row = await this.#store.end(end, this.#own());
		if (this.#live.get(keyOf(session, id)) === live) this.#live.delete(keyOf(session, id));
		this.#wake(live);
		this.#changed(session);
		this.#followOn(session);
		if (row?.told === "due") this.#tellSoon(session);
		await this.#let({ ...live.row });
	}

	/** Closes the terminal of a command that ended, and with it whatever that left behind. */
	async #let(row: CommandRecord): Promise<void> {
		const ctx = this.#own();
		const { session, id, start } = row;
		if (isMoved(id)) return void (await this.#store.let({ session, id, start }, ctx));
		try {
			const { terminals } = await this.#reach(row.machine, row.machineKind, ctx);
			const kept =
				row.kept !== "" ? row.kept : (await terminals?.list(this.#scope))?.find(({ tag }) => isTagOf(tag, row))?.id;
			if (kept !== undefined) await terminals?.close(this.#scope, kept);
		} catch (error) {
			if (this.#isEnded) return;
			if (codeOf(error) !== "ENOENT") {
				// Its machine is away: tried again, and at the next start.
				setTimeout(() => {
					if (!this.#isEnded) this.#background("closing an ended command", this.#let(row));
				}, RETRY_MAX).unref();
				return;
			}
		}
		await this.#store.let({ session, id, start }, ctx);
	}

	async #stop(live: Live, by: Why): Promise<void> {
		live.stoppedBy ??= by;
		if (live.moved !== undefined) return this.#stopMoved(live, by);
		live.remote?.write("\x03");
		if (live.remote !== undefined) await this.#over(live, GRACE);
		if (live.isOver) return;
		try {
			const { terminals } = await this.#reach(live.row.machine, live.row.machineKind, this.#own());
			if (terminals === undefined) throw unreachable();
			if (live.row.kept !== "") await terminals.close(this.#scope, live.row.kept);
		} catch (error) {
			if (codeOf(error) !== "ENOENT") {
				// It may run still.
				live.stoppedBy = undefined;
				throw error;
			}
		}
		await this.#over(live, GONE);
		await this.#finish(live, by, "");
	}

	async #stopMoved(live: Live, by: Why): Promise<void> {
		const { session, id } = live.row;
		const asked = this.#onCalls(session, (calls, root) => calls.stop({ id: id as CommandId }, root));
		if (by === "archived") {
			// Its worker ends with the session, and what it ran with that.
			asked.catch(() => undefined);
			await this.#over(live, ARCHIVED_WAIT);
		} else {
			try {
				await asked;
			} catch (error) {
				live.stoppedBy = undefined;
				throw unreachable(error);
			}
			await this.#over(live, GONE);
		}
		await this.#finish(live, by, "");
	}

	/** Until `live` is over, for at most `ms`. */
	#over(live: Live, ms: number, signal?: AbortSignal): Promise<void> {
		if (live.isOver && !this.#live.has(keyOf(live.row.session, live.row.id))) return Promise.resolve();
		return new Promise((done) => {
			const end = () => {
				clearTimeout(timer);
				live.waiters.delete(end);
				signal?.removeEventListener("abort", end);
				done();
			};
			const timer = setTimeout(end, ms);
			live.waiters.add(end);
			signal?.addEventListener("abort", end, { once: true });
		});
	}

	#wake(live: Live): void {
		for (const waiter of [...live.waiters]) waiter();
	}

	#hold(row: CommandRecord, record?: ShellRecord): Live {
		const shell: LiveShell | undefined = record && {
			record,
			listener: new Listener(record.token),
			state: "unknown",
			folder: row.folder,
			n: 0,
			left: record.left,
			storing: Promise.resolve(),
		};
		const moved = isMoved(row.id) ? { heardAt: Date.now(), printed: 0 } : undefined;
		const live: Live = {
			row,
			out: new Output(),
			isOver: false,
			delay: RETRY_FIRST,
			waiters: new Set(),
			shell,
			moved,
		};
		this.#live.set(keyOf(row.session, row.id), live);
		this.#followOn(row.session);
		return live;
	}

	/** Follows `session` while something of it runs: archived or removed, it has that stopped. */
	#followOn(session: SessionId): void {
		const runs = [...this.#live.values()].some((live) => live.row.session === session);
		const watch = this.#followed.get(session);
		if (runs && watch === undefined && !this.#isEnded) {
			const own = new AbortController();
			this.#followed.set(session, own);
			this.#background("following a session", this.#untilGone(session, own.signal));
		} else if (!runs && watch !== undefined) {
			this.#followed.delete(session);
			watch.abort();
		}
	}

	async #untilGone(session: SessionId, signal: AbortSignal): Promise<void> {
		const ctx = this.#own();
		const scope = withAbortSignal(signal, ctx);
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey({ kind: "server" }) });
		if (signal.aborted) return access.release();
		signal.addEventListener("abort", () => access.release(), { once: true });
		try {
			for (;;) {
				await until(access.answer, (answer) => answer === null, scope);
				// A reload may say nothing for a moment: only a live answer counts, and only if the store says the same.
				await until(access.state, (state) => state.kind === "live", scope);
				if (access.answer.value === null && (await this.isGone(session, ctx))) break;
				await until(access.answer, (answer) => answer !== null, scope);
			}
		} catch (error) {
			if (signal.aborted) return;
			throw error;
		}
		await this.stopAll(session);
	}

	/** Whether `session` is archived or removed. */
	async isGone(session: SessionId, ctx: Ctx): Promise<boolean> {
		// Cast: a session is a workspace.
		const [line] = await this.#things.archivedOf({ workspaces: [session as string as WorkspaceId] }, ctx);
		return line === undefined || line.archived;
	}

	/** Stops all that runs in `session`, which is archived or removed; a machine that is away is asked again. */
	async stopAll(session: SessionId): Promise<void> {
		for (let turn = 0; !this.#isEnded; turn++) {
			const lives = [...this.#live.values()].filter((live) => live.row.session === session);
			if (lives.length === 0) return;
			await Promise.all(lives.map((live) => this.#stop(live, "archived").catch(() => undefined)));
			if (turn > 0) await new Promise((done) => setTimeout(done, RETRY_MAX).unref());
			if (!(await this.isGone(session, this.#own()))) return;
		}
	}

	#tellSoon(session: SessionId, after = TELL_AFTER): void {
		if (this.#isEnded) return;
		const teller = this.#tellers.get(session) ?? { timer: undefined, tries: 0 };
		clearTimeout(teller.timer);
		teller.timer = setTimeout(() => this.#background("telling of ended commands", this.#tell(session)), after);
		this.#tellers.set(session, teller);
	}

	/** Tells the agents of `session` what ended, unless they were told too often lately: then as soon as they may be. */
	async #tell(session: SessionId): Promise<void> {
		const ctx = this.#own();
		const teller = this.#tellers.get(session) ?? { timer: undefined, tries: 0 };
		if (await this.isGone(session, ctx)) {
			// Nothing wakes a session that was put away.
			for (const { id } of (await this.#store.due({}, ctx)).filter((row) => row.session === session))
				await this.#store.known({ session, id }, ctx);
			this.#tellers.delete(session);
			return;
		}
		const now = epochNow();
		const { commands, next } = await this.#store.telling({ session, now }, ctx);
		if (commands.length === 0) {
			if (next > now) this.#tellSoon(session, next - now + 50);
			else this.#tellers.delete(session);
			return;
		}
		const byConversation = new Map<ConversationKey, CommandRecord[]>();
		for (const row of commands)
			byConversation.set(row.conversation, [...(byConversation.get(row.conversation) ?? []), row]);
		for (const [conversation, rows] of byConversation) {
			const ended = await Promise.all(
				rows.map(async (row) => ({
					...row,
					output: (await this.#store.printed({ session, id: row.id }, ctx)).text,
				})),
			);
			const input = {
				text: toldText(ended),
				author: { kind: "plugin", plugin: shellPlugin.name, name: "Shell" } as const,
				entry: {
					kind: ToldEntry.kind,
					data: {
						commands: rows.map(({ id, command, why, exit }) => ({
							id,
							command: command.slice(0, 200),
							why,
							exit,
						})),
					},
				},
				requestId: rows
					.map(({ id, start }) => `${id}.${start}`)
					.join(" ")
					.slice(0, 200),
				whenBusy: "steer" as const,
			};
			const send = (to: { readonly conversation?: ConversationKey }) =>
				onWorker(this.#runtime.value.host, SessionControl, { session }, ctx, (control, root) =>
					control.send({ ...input, ...to }, root),
				);
			try {
				await send({ conversation }).catch((error) => {
					// A subagent's conversation may be over: its session's own is told.
					if (isChordError(error, "invalid") || isChordError(error, "gone")) return send({});
					throw error;
				});
				teller.tries = 0;
			} catch (error) {
				if (this.#isEnded) return;
				await this.#store.untold({ session, ids: rows.map(({ id }) => id) }, ctx);
				if (++teller.tries >= TELL_TRIES) {
					// They stay in the list, and are told with the next that ends or after a restart.
					this.#tellers.delete(session);
					reportError("shell: telling a session of its ended commands", error, BACKGROUND_CONTEXT);
					return;
				}
				this.#tellers.set(session, teller);
				this.#tellSoon(session, TELL_AGAIN);
			}
		}
	}

	/** Which of `sessions` have something running or still to be told. */
	async among(sessions: readonly SessionId[], ctx: Ctx): Promise<SessionId[]> {
		const busy = new Set<string>(
			[...this.#live.values()]
				.filter(({ shell }) => shell === undefined || shell.state !== "ready" || shell.now !== undefined)
				.map((live) => live.row.session),
		);
		for (const { session } of await this.#store.due({}, ctx)) busy.add(session);
		return sessions.filter((session) => busy.has(session));
	}

	/** What runs on `machine`. */
	runningOn(machine: MachineId): CommandRecord[] {
		return [...this.#live.values()].filter((live) => live.row.machine === machine).map(({ row }) => row);
	}

	#changed(session: SessionId): void {
		for (const key of [session, ""]) for (const changed of this.#watchers.get(key) ?? []) changed();
	}

	#changedSoon(session: SessionId): void {
		const pause = this.#pauses.get(session);
		if (pause !== undefined) {
			pause.isDue = true;
			return;
		}
		for (const changed of this.#watchers.get(session) ?? []) changed();
		const own = {
			isDue: false,
			timer: setTimeout(() => {
				this.#pauses.delete(session);
				if (own.isDue) this.#changedSoon(session);
			}, OUTPUT_EVERY),
		};
		this.#pauses.set(session, own);
	}

	/** The kind of machine `machine`, as the server sees it in `session`. */
	async #kindOf(session: SessionId, machine: string, ctx: Ctx): Promise<KindName> {
		const answer = await this.#things.answerOf(
			{
				workspace: session as string as WorkspaceId,
				thing: machine as MachineId,
				callerKey: callerKey({ kind: "server" }),
			},
			ctx,
		);
		if (
			answer === null ||
			idOf(Machine, { thing: machine as MachineId, kind: answer.kind, implements: answer.implements }) === undefined
		)
			throw unreachable();
		return answer.kind;
	}

	/** By its kind alone: an archived session no longer sees its machine, and what it left there is still stopped. */
	async #reach(machine: string, kind: KindName, ctx: Ctx) {
		try {
			const host = await this.#keep.value.reach(machine as MachineId, kind, ctx);
			if (host !== undefined) return host;
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			throw unreachable(error);
		}
		throw unreachable();
	}

	#own(): Ctx {
		if (this.#ctx === undefined) throw new Error("shell: the engine has not begun");
		return this.#ctx;
	}

	#background(what: string, work: Promise<void>): void {
		work.catch((error: unknown) => {
			if (!this.#isEnded) reportError(`shell: ${what}`, error, BACKGROUND_CONTEXT);
		});
	}
}

const namedOf = ({ record, folder, now, state }: LiveShell): AgentNamed => ({
	name: record.name,
	host: record.host,
	folder,
	busy: now?.command ?? (state === "ready" ? "" : "(unknown)"),
});

function sentOf(
	{ n, out, at }: NonNullable<LiveShell["now"]>,
	state: Sent["state"],
	exit: string,
	folder: string,
): Sent {
	const { text, isCut } = lastLines(out.text, LINES_MAX, READ_CHARACTERS);
	return {
		n,
		state,
		exitCode: exit === "" ? null : Number(exit),
		output: text,
		isCut: isCut || out.isCut,
		folder,
		seconds: Math.round((Date.now() - at) / 1_000),
	};
}

const unreachable = (error?: unknown) =>
	invalid("args", `shell: the machine can't be reached${error instanceof Error ? `: ${error.message}` : ""}`, {
		message: messages.message("unreachable"),
	});

const callOver = () =>
	invalid("args", "shell: this command is over already", { message: messages.message("callOver") });

const noKeeping = () =>
	invalid(
		"args",
		"shell: this machine can't keep commands running: it has no pi-env helper, or an old one. Use bash.",
		{
			message: messages.message("noKeeping"),
		},
	);

const notStarted = (error: unknown) =>
	invalid("args", `shell: it could not be started: ${error instanceof Error ? error.message : String(error)}`, {
		message: messages.message("notStarted"),
	});
