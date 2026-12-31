// The models that are harnesses, each with an agent loop and tools of its own: what such a one does passes no hook of
// Pi's, so a lock on tools holds nothing there. Pi has no mark for them. These are this repository's own; one of another
// plugin isn't known.

/** Their providers' kinds, as the server knows them. */
export const HARNESS_KINDS: ReadonlySet<string> = new Set([
	"edgardo.harnesses.provider",
	"edgardo.antigravity.provider",
	"edgardo.claude-code.provider",
]);

/** Their models' APIs, as a session's worker knows them. */
export const HARNESS_APIS: ReadonlySet<string> = new Set([
	"agent-harness",
	"antigravity-acp",
	"claude-code-stream-json",
]);
