// What a session's line in the sidebar says of its agents: pure functions, tested without a page.

/** An agent's run as the sessions plugin tells it. */
type Run = {
	readonly kind: string;
	readonly work?: { readonly startedAt: number; readonly rounds: number; readonly step: Step } | undefined;
};
type Step = { readonly kind: string; readonly names?: readonly string[] };

/** What an agent does right now: a word for the usual tools, else the tool's own name (`using`). */
export type Doing =
	| { readonly kind: "thinking" | "compacting" | "command" | "script" | "reading" | "editing" | "working" }
	| { readonly kind: "using"; readonly tool: string };

const TOOLS: Readonly<Record<string, "command" | "script" | "reading" | "editing">> = {
	bash: "command",
	codemode: "script",
	read: "reading",
	edit: "editing",
	write: "editing",
};

export function doingOf(step: Step): Doing {
	if (step.kind === "thinking" || step.kind === "compacting") return { kind: step.kind };
	const tool = step.kind === "tools" ? step.names?.at(-1) : undefined;
	if (tool === undefined) return { kind: "working" };
	const known = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : undefined;
	// A plugin's tool is `<plugin>__<kind>__<verb>`: its last words say enough in a narrow line.
	return known === undefined
		? { kind: "using", tool: tool.split("__").slice(-2).join(" ").replaceAll("_", " ") }
		: { kind: known };
}

export type Progress = {
	readonly doing: Doing;
	readonly startedAt: number;
	readonly rounds: number;
	/** The other agents of the session at work. */
	readonly others: number;
};

/** The work under way in a session: its main agent's, else (it waits for them) a subagent's. */
export function progressOf(
	conversations: readonly { readonly conversation: string; readonly run: Run }[],
	main: string | null,
): Progress | undefined {
	const busy = conversations.filter(({ run }) => run.kind === "busy");
	const lead = busy.find(({ conversation }) => conversation === main) ?? busy[0];
	const work = lead?.run.work;
	if (work === undefined) return undefined;
	return { doing: doingOf(work.step), startedAt: work.startedAt, rounds: work.rounds, others: busy.length - 1 };
}

/** How long, in its two largest units: `42s`, `3m`, `1h 5m`. */
export function lasted(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const minutes = Math.floor(seconds / 60);
	if (minutes === 0) return `${seconds}s`;
	const hours = Math.floor(minutes / 60);
	return hours === 0 ? `${minutes}m` : minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}
