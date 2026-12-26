// Which pull requests a tool call opened, if any: pure, so every rule is tested without an agent. The rules for shell
// commands follow Martin Gratzer's pull-request plugin and dbachelder's pi-roam-threads (both MIT, see LICENSE).

import type { PullRef } from "./contract.ts";
import { keyOf, pullsIn } from "./refs.ts";

type Call = { readonly name: string; readonly arguments: unknown };
type Result = { readonly output?: unknown; readonly structuredOutput?: unknown; readonly isError?: boolean };

/** Where a shell starts a command, past `NAME=value`, the usual wrappers and the folder a program is named with. */
const START = String.raw`(?:^|[;&|({\n]|\b(?:do|then|else)\s)\s*(?:(?:\w+=\S*|env|time|nohup|timeout\s+\S+)\s+)*(?:[^\s;&|(){}'"]*\/)?`;
const OPENS = new RegExp(`${START}gh\\s+pr\\s+(?:create|new)\\b`);
/** These may print other pull requests' addresses. Only as commands: a description may well name them. */
const LISTS = new RegExp(`${START}gh\\s+(?:pr\\s+(?:list|status)|search\\s+prs|api)\\b`);

/**
 * The pull requests `call` opened, oldest first: those a command running `gh pr create` printed, each alone on its line
 * as `gh` does, or the one a tool named for it answered. A branch that has one already fails with that one's address,
 * which is the session's as well. A command that also lists pull requests names none for sure.
 */
export function madeBy(call: Call, result: Result): PullRef[] {
	const args = call.arguments as { readonly command?: unknown } | null | undefined;
	if (/create_?pull_?request/i.test(call.name)) return pullsIn(textOf(result.output)).slice(-1);
	const command = typeof args?.command === "string" ? args.command : "";
	if (!OPENS.test(command) || LISTS.test(command)) return [];
	const { output: whole } = (result.structuredOutput ?? {}) as { readonly output?: unknown };
	const lines = (typeof whole === "string" ? whole : textOf(result.output)).split("\n").map((line) => line.trim());
	const made = lines.filter((line) => /^https:\/\/\S+\/pull\/\d+$/.test(line)).flatMap(pullsIn);
	return [...new Map(made.map((ref) => [keyOf(ref), ref])).values()];
}

function textOf(output: unknown): string {
	if (typeof output === "string") return output;
	if (!Array.isArray(output)) return "";
	return output.map((part: { text?: unknown }) => (typeof part?.text === "string" ? part.text : "")).join("\n");
}
