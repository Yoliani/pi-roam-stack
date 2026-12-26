// Pi's own `bash`, with a way to go on in the background while it runs. Pi's tool runs the command, from first to last:
// this only passes its output on, and keeps the end of it. While nobody moves a call, what it answers, prints and
// throws is Pi's, untouched. A moved one is answered at once, and Pi's tool goes on without its caller: its time limit
// counts on, and what it prints comes here.
//
// A command starts once: whatever fails before Pi's tool was called leaves the call to that tool as if this weren't
// here, and nothing calls it again after.
//
// What runs is kept beside the module, not in it: after a reload of this plugin the new code finds it and goes on.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ToolExecutionApi, ToolExecutionResult, ToolRegistration } from "@earendil-works/pi-roam/v1/worker";
import { KEPT_ENDED, tail } from "./output.ts";

type Execute = ToolRegistration["execute"];
type Answer = Awaited<ReturnType<Execute>>;

/** How a moved command ended: `exit` `""`: nobody knows; `note` says more, such as a time limit that was reached. */
export type Ending = { readonly exit: string; readonly note: string };

/** A bash call under way, or moved. */
export type Call = {
	readonly call: string;
	readonly command: string;
	/** The calling conversation, as Pi numbers it. */
	readonly conversation: string;
	readonly startedAt: number;
	/** The end of what it printed, and how much that was in all. */
	text: string;
	printed: number;
	/** The name it goes on under; `undefined`: its caller waits. */
	id?: string | undefined;
	ending?: Ending | undefined;
	/** Answers its caller and lets it go on; `false`: it was over already. */
	readonly move: (id: string) => boolean;
	/** Ends it, once moved. */
	readonly stop: () => void;
};

export type Calls = {
	readonly all: Map<string, Call>;
	/** Called with each change, by whichever code is in charge now. */
	changed: () => void;
};

/** The calls of this process, whatever code of this plugin started them. */
export function calls(): Calls {
	const shared = globalThis as { [KEY]?: Calls };
	const known = shared[KEY];
	if (known !== undefined) return known;
	const made: Calls = { all: new Map(), changed: () => {} };
	shared[KEY] = made;
	// A worker that ends takes the moved ones along: nobody would see or stop them. Once per process, and never taken
	// back: the plugin's own end comes before that of the process.
	process.once("exit", () => {
		for (const call of made.all.values()) if (call.id !== undefined) call.stop();
	});
	return made;
}
const KEY = Symbol.for("edgardo.shell.bash.1");

const answerOf = (id: string, text: string, seconds: number): ToolExecutionResult => {
	const words =
		`A person moved this command to the background as ${id} after ${seconds} s. It still runs and has no exit code yet. ` +
		`You get a message when it ends; don't start it again. Read or stop it with this id (Shell: read, wait, stop).`;
	const end = tail(text, 4_000);
	return {
		output: [{ type: "text", text: end === "" ? words : `${end}\n\n${words}` }],
		// Pi's schema for it asks for a code. No program reads this one: only the model's own calls can be moved.
		structuredOutput: { output: end, truncated: end.length < text.length, exitCode: -1, movedTo: id },
	};
};

/** `base` with calls that can be moved, while `mayMove` says so as one begins. */
export function movable<Tool extends ToolRegistration>(
	base: Tool,
	mayMove: () => boolean,
	report: (error: unknown) => void,
): Tool {
	const execute: Execute = (args, api, context) => {
		let prepared: Prepared;
		try {
			// A script needs an exit code from the call it makes.
			if (api.caller !== "model" || !mayMove()) return base.execute(args, api, context);
			prepared = prepare(args, api, context, report);
		} catch (error) {
			report(error);
			return base.execute(args, api, context);
		}
		return prepared.run((ownApi, ownContext) => base.execute(args, ownApi, ownContext));
	};
	return { ...base, execute };
}

type Prepared = {
	readonly run: (start: (api: ToolExecutionApi, context: Context) => Promise<Answer>) => Promise<Answer>;
};

function prepare(args: unknown, api: ToolExecutionApi, context: Context, report: (error: unknown) => void): Prepared {
	const { all } = calls();
	// The command goes on whatever happens to the telling of it.
	const changed = () => {
		try {
			calls().changed();
		} catch (error) {
			report(error);
		}
	};
	const command = String((args as { readonly command?: unknown }).command ?? "");
	const own = new AbortController();
	const caller = context.abortSignal;
	const stopped = () => own.abort(caller?.reason);
	const startedAt = Date.now();
	const name = `${api.taskId}`;
	let settle: (answer: ToolExecutionResult) => void = () => {};
	const moved = new Promise<ToolExecutionResult>((done) => {
		settle = done;
	});
	const call: Call = {
		call: name,
		command,
		conversation: String(api.conversationId),
		startedAt,
		text: "",
		printed: 0,
		move: (id) => {
			if (call.id !== undefined || !all.has(name) || own.signal.aborted) return false;
			call.id = id;
			caller?.removeEventListener("abort", stopped);
			settle(answerOf(id, call.text, Math.round((Date.now() - startedAt) / 1_000)));
			changed();
			return true;
		},
		stop: () => own.abort(new Error("stopped")),
	};
	const decoder = new TextDecoder();
	const keep = (chunk: string | Uint8Array) => {
		const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
		call.printed += text.length;
		call.text += text;
		if (call.text.length > KEPT_ENDED * 1.5) call.text = tail(call.text, KEPT_ENDED);
		if (call.id !== undefined) changed();
	};
	const ownApi: ToolExecutionApi = {
		...api,
		output: (chunk, skipped) => {
			// Pi's own first: nothing here can keep it from the caller.
			if (call.id === undefined) api.output(chunk, skipped);
			keep(chunk);
		},
		diagnostic: (diagnostic) => {
			if (call.id === undefined) api.diagnostic(diagnostic);
		},
		details: async (value, ctx) => {
			if (call.id === undefined) await api.details(value, ctx);
		},
		retainedOutput: () => (call.id === undefined ? api.retainedOutput() : { text: call.text, truncated: true }),
	};
	const ownContext = detached(context, own.signal);
	if (caller?.aborted === true) stopped();
	else caller?.addEventListener("abort", stopped, { once: true });
	return {
		run: (start) => {
			const answered = start(ownApi, ownContext);
			all.set(name, call);
			const over = (ending: Ending) => {
				caller?.removeEventListener("abort", stopped);
				call.ending = ending;
				// A moved one stays until its end was told.
				if (call.id === undefined) all.delete(name);
				changed();
			};
			answered.then(
				(answer) => over(endingOf(answer)),
				(error: unknown) => over({ exit: "", note: error instanceof Error ? error.message : String(error) }),
			);
			changed();
			return Promise.race([answered, moved]);
		},
	};
}

/**
 * `context` with `signal` in the place of its caller's: what is cancelled with the caller goes on. Only the signal is
 * another; whatever else a plugin put there is found as before.
 */
function detached(context: Context, signal: AbortSignal): Context {
	const callers = context.abortSignal;
	return {
		abortSignal: signal,
		telemetry: context.telemetry,
		value: (key) => {
			const value = context.value(key);
			return value !== undefined && value === callers ? (signal as typeof value) : value;
		},
		toString: () => `${context}.Detached`,
	};
}

function endingOf(answer: Answer): Ending {
	const value = (answer as ToolExecutionResult).structuredOutput as { readonly exitCode?: unknown } | undefined;
	return { exit: typeof value?.exitCode === "number" ? String(value.exitCode) : "", note: "" };
}
