// Which pull request a tool call opened, if any: pure, so every rule is tested without an agent.

import type { PullRef } from "./contract.ts";
import { pullsIn } from "./refs.ts";

type Call = { readonly name: string; readonly arguments: unknown };
type Result = { readonly output?: unknown; readonly isError?: boolean };

/**
 * The pull request `call` opened: a command running `gh pr create` or a tool named for it, whose output names one. `gh`
 * prints its address last; a branch that has one already fails with that one's address, which is the session's as well.
 */
export function madeBy(call: Call, result: Result): PullRef | undefined {
	const args = call.arguments as { readonly command?: unknown } | null | undefined;
	const command = typeof args?.command === "string" ? args.command : "";
	const creates = /\bgh\s+pr\s+(create|new)\b/.test(command) || /create_?pull_?request/i.test(call.name);
	return creates ? pullsIn(textOf(result.output)).at(-1) : undefined;
}

function textOf(output: unknown): string {
	if (typeof output === "string") return output;
	if (!Array.isArray(output)) return "";
	return output.map((part: { text?: unknown }) => (typeof part?.text === "string" ? part.text : "")).join("\n");
}
