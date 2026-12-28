// How a harness's program starts: with plain pipes on the machine Pi Roam runs on (`launchHere`), or wherever another
// `Launch` puts it (`runs.ts`: a machine Pi reaches).

import { spawn } from "node:child_process";
import { FIND_OUTSIDE_APPS } from "../engine/find.ts";

/** A running program. When it exits or can't be started, `exited` settles. */
export type Pipe = {
	/** The full path it runs in, where that isn't the folder asked for (`~`). */
	readonly folder?: string;
	write(data: string): void;
	closeStdin(): void;
	/** Ends it: asked first, killed if it stays. */
	close(): void;
	/** Its exit in words (`exit 1`); rejects when it couldn't start or was lost. */
	readonly exited: Promise<string>;
};

export type Launch = (
	argv: readonly string[],
	cwd: string,
	output: { stdout(bytes: Uint8Array): void; stderr(bytes: Uint8Array): void },
) => Promise<Pipe>;

/** `folder` with a leading `~` as `home`. */
export const inHome = (folder: string, home: string): string => folder.replace(/^~(?=\/|$)/, () => home);

/** The program isn't on the machine's `PATH`. */
export class NotInstalled extends Error {}

export const launchHere: Launch = async ([command = "", ...args], cwd, output) => {
	// A process group of its own: `npx` and shell wrappers run the harness as a child, which must end with them.
	const group = process.platform !== "win32";
	const child = spawn(command, args, { cwd, detached: group, stdio: ["pipe", "pipe", "pipe"] });
	child.stdout.on("data", output.stdout);
	child.stderr.on("data", output.stderr);
	// A write to a process that just ended: `exited` tells it.
	child.stdin.on("error", () => {});
	const exited = new Promise<string>((resolve, reject) => {
		child.on("error", (error: NodeJS.ErrnoException) =>
			reject(error.code === "ENOENT" ? new NotInstalled(command) : error),
		);
		child.on("close", (code, signal) => resolve(signal ?? `exit ${code}`));
	});
	const killAll = () => {
		try {
			if (group && child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
			else child.kill("SIGKILL");
		} catch {
			// It ended meanwhile.
		}
	};
	return {
		write: (data) => void child.stdin.write(data),
		closeStdin: () => void child.stdin.end(),
		close: () => {
			child.stdin.end();
			child.kill("SIGTERM");
			const kill = setTimeout(killAll, 5_000);
			kill.unref();
			child.once("close", () => clearTimeout(kill));
		},
		exited,
	};
};

/**
 * `argv` for a machine reached without a login shell: run with the `PATH` the person's own shell has there, and the
 * usual places programs are installed; exit 127 when the program isn't on it.
 */
export const withLoginPath = (argv: readonly string[], notInApp = false): readonly string[] => [
	"/bin/sh",
	"-c",
	[
		`p=$("\${SHELL:-/bin/sh}" -lic 'printf "\\n__PATH__%s\\n" "$PATH"' </dev/null 2>/dev/null | sed -n 's/^__PATH__//p' | tail -n 1)`,
		`PATH="\${p:+$p:}$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"`,
		"export PATH",
		...(notInApp ? [FIND_OUTSIDE_APPS, `f=$(outside "$1") || exit 127`, "shift", `exec "$f" "$@"`] : []),
		`command -v "$1" >/dev/null 2>&1 || exit 127`,
		`exec "$@"`,
	].join("\n"),
	"sh",
	...argv,
];
