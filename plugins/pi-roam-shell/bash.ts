// The `bash` calls of a session's worker: which take a while, so that people can move them, and what the moved ones
// print, told to the server. It runs beside the calls, never in their way: a server that doesn't answer changes nothing
// for them.

import {
	type Admission,
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	deny,
	epochOf,
	type FacetHost,
	isChordError,
	type PiRoamPrincipal,
	type RegistryValue,
	reportError,
	untilAborted,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineExtension,
	type ToolRegistration,
	WorkerBusy,
	WorkerRuntime,
	wrapTool,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type HeldThing,
	HeldThings,
	type Holding,
	type OpenHarness,
	SessionHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Call, calls, movable } from "./bash-wrap.ts";
import { ShellTools } from "./contract.ts";
import { AgentShell, BashCalls, type CommandId, type Report, type RunningCall } from "./own.ts";
import { shellPlugin } from "./plugin.ts";

/** A call is told of once it takes this long, in ms: most are over by then. */
const LONG = 2_000;
/** How often the server hears of what is under way, also when nothing changed. */
const BEAT = 15_000;
const OUTPUT_EVERY = 1_000;

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("shell: for the server alone");

export function serveBash(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, shellPlugin.id("bash-wrap"), (own) => {
		const held = own.registry(HeldThings);
		const wrap = wrapTool({ name: "bash" } as ToolRegistration, (base) =>
			movable(
				base,
				() => isOn(held),
				(error) => reportError("shell: a bash command can't be moved to the background", error),
			),
		);
		own.contribute(HarnessPlugins, [defineExtension({ name: shellPlugin.id("bash"), wraps: [wrap] })]);
	});
	contribute(host, shellPlugin.id("bash-tells"), (own) => {
		const runtime = own.registry(WorkerRuntime).value;
		const harness = own.registry(SessionHarness);
		const busy = own.writable<number>(0);
		own.contribute(WorkerBusy, busy);
		own.onLive(async (ctx) => {
			const teller = new Teller(runtime, harness, (count) => busy.set(count));
			teller.begin();
			try {
				await untilAborted(ctx);
			} finally {
				teller.end();
			}
		});
	});
	host.serve(
		BashCalls,
		() => ({
			move: async ({ call, id }) => {
				const found = calls().all.get(call);
				return found !== undefined && found.ending === undefined && found.move(id);
			},
			stop: async ({ id }) => {
				for (const call of calls().all.values()) if (call.id === id) call.stop();
				return null;
			},
		}),
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

/** Whether the nearest Shell tools of the agents have `move` switched on, at this moment. */
function isOn(held: RegistryValue<Holding | undefined | null>): boolean {
	// Cast: the slot of this kind has its things alone.
	const nearest = held.value?.things.get(ShellTools.name)?.at(-1) as HeldThing<typeof ShellTools> | undefined;
	if (nearest?.ref.state.value.kind !== "live") return false;
	const use = withTicks(nearest.ref, "use");
	return use !== undefined && !use.disabled.value.some((name) => name === "move");
}

type Told = { at: number; isEnded: boolean };

class Teller {
	readonly #runtime: WorkerRuntime;
	readonly #harness: RegistryValue<OpenHarness | undefined>;
	readonly #busy: (count: number) => void;
	/** How far the server knows each moved one. */
	readonly #told = new Map<string, Told>();
	/**
	 * The long calls the server was last told of; `undefined`: nobody knows, as at first (a worker before this one may
	 * have told of some) and after a failure. Then it is told also of none.
	 */
	#shown: string | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#dueAt = 0;
	#isTelling = false;
	#isAgain = false;
	#isEnded = false;

	constructor(runtime: WorkerRuntime, harness: RegistryValue<OpenHarness | undefined>, busy: (count: number) => void) {
		this.#runtime = runtime;
		this.#harness = harness;
		this.#busy = busy;
	}

	begin(): void {
		calls().changed = () => this.#look();
		this.#look();
	}

	/** The plugin goes, or is loaded anew: what runs goes on, and waits for the code that comes. */
	end(): void {
		this.#isEnded = true;
		clearTimeout(this.#timer);
		calls().changed = () => {};
	}

	/** Tells the server when that is next due. */
	#look(): void {
		if (this.#isEnded) return;
		const all = [...calls().all.values()];
		this.#busy(all.filter((call) => call.id !== undefined).length);
		const now = Date.now();
		const long = all.filter((call) => call.id === undefined && now - call.startedAt >= LONG);
		const waits = all.filter((call) => call.id === undefined && now - call.startedAt < LONG);
		const news = all.some((call) => {
			const told = call.id === undefined ? undefined : this.#told.get(call.id);
			return call.id !== undefined && (told === undefined || call.ending !== undefined);
		});
		const prints = all.some((call) => call.id !== undefined && this.#told.get(call.id)?.at !== call.printed);
		if (news || namesOf(long) !== this.#shown) this.#in(0);
		else if (prints) this.#in(OUTPUT_EVERY);
		else if (all.some((call) => call.id !== undefined) || long.length > 0) this.#in(BEAT);
		if (waits.length > 0) this.#in(Math.min(...waits.map((call) => call.startedAt)) + LONG - now + 5);
	}

	#in(ms: number): void {
		const at = Date.now() + ms;
		if (this.#timer !== undefined && this.#dueAt <= at) return;
		clearTimeout(this.#timer);
		this.#dueAt = at;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			void this.#tell();
		}, ms);
	}

	async #tell(): Promise<void> {
		if (this.#isTelling) {
			this.#isAgain = true;
			return;
		}
		this.#isTelling = true;
		let failed = false;
		try {
			await this.#send();
		} catch (error) {
			failed = true;
			this.#shown = undefined;
			// An archived session has nothing to tell any more: its worker is about to end.
			if (!this.#isEnded && !isChordError(error, "forbidden"))
				reportError("shell: telling the server of bash commands", error);
		} finally {
			this.#isTelling = false;
		}
		if (this.#isEnded) return;
		if (failed) this.#in(BEAT);
		else if (this.#isAgain) this.#in(0);
		this.#isAgain = false;
		if (!failed) this.#look();
	}

	async #send(): Promise<void> {
		const now = Date.now();
		const all = [...calls().all.values()];
		const long: RunningCall[] = [];
		const named: Call[] = [];
		for (const call of all) {
			if (call.id !== undefined || now - call.startedAt < LONG) continue;
			named.push(call);
			const conversation = conversationKey(Number(call.conversation) as ConversationId);
			const location = await this.#harness.value?.location(conversation, ctxOf());
			if (location === undefined) continue;
			const { call: name, command, startedAt } = call;
			long.push({ call: name, command, startedAt: epochOf(startedAt), conversation, location });
		}
		const shown = namesOf(named);
		const moved = all.filter((call) => call.id !== undefined);
		if (shown === this.#shown && moved.length === 0 && long.length === 0) return;
		const sent = moved.map((call) => {
			const told = this.#told.get(call.id!);
			const from = call.printed - call.text.length;
			const isWhole = told === undefined || told.at < from;
			const at = isWhole ? from : told.at;
			return {
				call,
				at,
				text: call.text.slice(at - from),
				isWhole,
				ending: call.ending ?? null,
				until: call.printed,
			};
		});
		const report: Report = {
			calls: long,
			moved: sent.map(({ call, at, text, isWhole, ending }) => ({
				id: call.id as CommandId,
				at,
				text,
				isWhole,
				ending,
			})),
		};
		const { session, host } = this.#runtime;
		const { again, gone } = await host.root(
			async (root) => (await root.get(AgentShell, { session })).report(report, root),
			ctxOf(),
		);
		this.#shown = shown;
		for (const { call, ending, until } of sent) {
			const id = call.id as CommandId;
			if (again.includes(id)) this.#told.delete(id);
			else if (gone.includes(id)) call.stop();
			else this.#told.set(id, { at: until, isEnded: ending !== null });
			if (ending !== null && !again.includes(id)) {
				calls().all.delete(call.call);
				this.#told.delete(id);
			}
		}
	}
}

const ctxOf = () => withAbortSignal(AbortSignal.timeout(20_000), BACKGROUND_CONTEXT);

const namesOf = (long: readonly Call[]) => long.map(({ call }) => call).join(" ");
