// The models that are harnesses, each with an agent loop and tools of its own: what such a one does passes no hook of
// Pi's, so a lock on tools holds nothing there. Pi has no mark for them. These are this repository's own; one of another
// plugin isn't known. That a model comes through a company's program makes it none: the Claude Code provider
// (`edgardo.claudecode`) starts `claude` without tools and gives each call to Pi, which runs it like any model's.

/** Each by its provider's kind, as the server knows it, and by its models' API, as a session's worker does. */
export const HARNESSES: readonly { readonly kind: string; readonly api: string }[] = [
	{ kind: "edgardo.harnesses.provider", api: "agent-harness" },
	{ kind: "edgardo.antigravity.provider", api: "antigravity-acp" },
];

export const isHarnessKind = (kind: string) => HARNESSES.some((each) => each.kind === kind);
export const isHarnessApi = (api: string) => HARNESSES.some((each) => each.api === api);
