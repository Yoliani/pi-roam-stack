// Where a claimed file lies, found on the session's machine: which repository, and the path in it. So the same file is
// known again in another worktree or clone. Git is asked for a claim alone, for a short time, and where it can't say, the
// file still counts by its whole path.

import { createHash } from "node:crypto";
import { posix } from "node:path";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { areaOf } from "./board.ts";
import type { ClaimedFile } from "./contract.ts";

/** How long it may take, in seconds. */
const TIMEOUT_S = 5;

/**
 * Four lines for each path: the whole path, git's common folder, the path in the repository, and where `origin` is; the
 * last three are empty outside one. The nearest folder that exists speaks for a file still to be made.
 */
const LOOK = `for p do
case $p in "~") p=$HOME;; "~/"*) p=$HOME/\${p#"~/"};; esac
d=$p; r=
while [ ! -d "$d" ]; do r=/\${d##*/}$r; d=\${d%/*}; [ -n "$d" ] || d=/; done
(cd "$d" 2>/dev/null || exit 0
w=$(pwd -P); [ "$w" = / ] && w=
c=$(git rev-parse --git-common-dir 2>/dev/null) && c=$(cd "$c" 2>/dev/null && pwd -P) || c=
i=; o=
if [ -n "$c" ]; then i=$(git rev-parse --show-prefix 2>/dev/null); i=\${i%/}$r; o=$(git config --get remote.origin.url 2>/dev/null); fi
printf '%s\\n%s\\n%s\\n%s\\n' "$w$r" "$c" "$i" "$o")
done`;

const keyOf = (...parts: string[]) => createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 32);

/** An `origin` as every clone has it: host and path, no user, password, port or `.git`; a folder counts on its machine. */
export function originOf(address: string, machine: string): string {
	const text = address.trim();
	const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]*@)?(\[[^\]]*\]|[^/:]*)(?::\d+)?\/+(.*)$/i.exec(text);
	const short = url === null ? /^(?:[^/@:]*@)?([^/:]+):(?!\/\/)(.*)$/.exec(text) : null;
	const [host, path] = url !== null ? [url[1]!, url[2]!] : short !== null ? [short[1]!, short[2]!] : ["", text];
	const at = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
	return `${host === "" ? machine : host}/${at}`.toLowerCase();
}

/** `files` as an agent in `env` on `machine` names them, each with where it lies. */
export async function claimedFiles(
	files: readonly string[],
	env: ExecutionEnv | undefined,
	machine: string,
	context: Context,
): Promise<ClaimedFile[]> {
	const paths = [...new Set(files.map((file) => areaOf(file.trim())))].map((area) =>
		env === undefined || /^[/~]/.test(area) ? area : posix.join(env.cwd, area),
	);
	/** By its whole path, as the agent or its folder says it. */
	const plain = (path: string): ClaimedFile => ({
		shown: path,
		// A path from an unknown folder is only shown: it can't be told whose it is.
		at: path.startsWith("/") ? [{ key: keyOf("disk", machine), path }] : [],
	});
	if (env === undefined || paths.length === 0) return paths.map(plain);
	let out = "";
	try {
		const done = await env.exec(
			["sh", "-c", LOOK, "sh", ...paths],
			{
				cwd: "/",
				timeout: TIMEOUT_S,
				env: { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
				onOutput: (text, _context, { stream }) => {
					if (stream === "stdout") out += text;
				},
			},
			context,
		);
		if (!done.ok) return paths.map(plain);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		if (error instanceof TypeError) throw error;
		return paths.map(plain);
	}
	const lines = out.split("\n");
	// A name with a line of its own in it, or a shell that gave up half way: nothing can be told apart then.
	if (lines.length !== paths.length * 4 + 1) return paths.map(plain);
	return paths.map((_path, index) => {
		const [whole = "", common = "", inside = "", origin = ""] = lines.slice(index * 4, index * 4 + 4);
		const at = [{ key: keyOf("disk", machine), path: whole === "" ? "/" : whole }];
		if (common === "") return { shown: at[0]!.path, at };
		const path = inside.replace(/^\/+/, "") || ".";
		at.push({ key: keyOf("git", machine, common), path });
		if (origin !== "") at.push({ key: keyOf("origin", originOf(origin, machine)), path });
		return { shown: path, at };
	});
}
