// Runs one command with keys in its environment, on whichever machine, and answers its output with the values hidden.
// The values go to the machine inside Pi's own connection to it (`ExecutionEnv.exec`'s `env`), so they are in no file and
// on no command line. The output is kept in memory only: a file with all of it would hold what is hidden here.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { type Hidden, hide } from "./hide.ts";
import type { Ran } from "./own.ts";

/** One variable of a command's environment; `hidden`: its value is hidden in the output. */
export type Given = Hidden & { readonly hidden: boolean };

/** The most of the output's end looked through for values, in characters. */
const KEPT = 256 * 1024;

/** What is dropped at a cut once values are hidden: a piece of one there was too short to be recognised. */
const CUT_EDGE = 64;

/** The most output an answer holds: its last lines, as the agents' own shell tool. */
const LINES_MAX = 2000;
const CHARACTERS_MAX = 50_000;

export async function runWithKeys(
	env: ExecutionEnv,
	{
		command,
		folder,
		given,
		timeout,
	}: {
		readonly command: string;
		readonly folder: string;
		readonly given: readonly Given[];
		readonly timeout: number;
	},
	context: Context,
): Promise<Ran> {
	const output = new Tail();
	const keys = given.filter(({ hidden }) => hidden);
	const result = await env.exec(
		// One stream, so that a line of errors never parts a value in two that would not be recognised.
		`exec 2>&1\n${command}`,
		{
			cwd: folder,
			env: Object.fromEntries(given.map(({ name, value }) => [name, value])),
			timeout,
			onOutput: (text) => output.push(text),
		},
		context,
	);
	context.abortSignal?.throwIfAborted();
	const { text, cut } = output.read();
	const end = lastOf((await hide(text, keys)).slice(cut ? CUT_EDGE : 0));
	const said = { output: end.text, cut: cut || end.cut };
	if (result.ok) return { ...said, exitCode: result.value.exitCode };
	const problem =
		result.error.code === "timeout"
			? `the command was stopped after ${timeout} seconds`
			: await hide(`the command didn't run: ${result.error.message}`, keys);
	return { ...said, exitCode: null, problem };
}

/** The end of an output. */
class Tail {
	#chunks: string[] = [];
	#size = 0;
	#cut = false;

	push(text: string): void {
		this.#chunks.push(text);
		this.#size += text.length;
		// Joined now and then, not at every chunk.
		if (this.#size > 2 * KEPT) this.#trim();
	}

	#trim(): void {
		const all = this.#chunks.join("");
		this.#cut ||= all.length > KEPT;
		this.#chunks = [all.slice(-KEPT)];
		this.#size = this.#chunks[0]!.length;
	}

	read(): { readonly text: string; readonly cut: boolean } {
		this.#trim();
		return { text: this.#chunks[0]!, cut: this.#cut };
	}
}

/** The last lines of `text`, hidden already: a cut can't part a value here. */
function lastOf(text: string): { readonly text: string; readonly cut: boolean } {
	const lines = text.split("\n");
	const kept = lines.length > LINES_MAX ? lines.slice(-LINES_MAX).join("\n") : text;
	const end = kept.slice(-CHARACTERS_MAX);
	return { text: end, cut: end.length < text.length };
}
