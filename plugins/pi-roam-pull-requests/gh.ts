// GitHub through the owner's `gh`, run on this Pi's own machine whatever machine a session works on, so one sign-in
// covers them all. Requests go in by its input: nothing a repository says reaches a command line.

import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { Problem } from "./contract.ts";

/** GitHub was not read, and why. */
export class GhError extends Error {
	readonly problem: Problem;
	constructor(problem: Problem) {
		super(problem.detail);
		this.problem = problem;
	}
}

export type Gh = {
	/** A GraphQL answer's `data`; parts GitHub refused are `null` in it. */
	readonly graphql: (host: string, query: string, signal?: AbortSignal) => Promise<Record<string, unknown>>;
	/** A REST answer to a GET. */
	readonly rest: (host: string, path: string, signal?: AbortSignal) => Promise<unknown>;
};

const TIMEOUT_MS = 30_000;

/** Where `gh` usually is: a desktop app's own PATH has none of these. */
const PLACES = ["/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", join(homedir(), ".local/bin")];

export const gh: Gh = {
	graphql: async (host, query, signal) => {
		const out = await run(["api", "graphql", "--hostname", host, "--input", "-"], JSON.stringify({ query }), signal);
		// One repository that is gone fails the command, with the others' answers still there.
		const answer = parsed(out.stdout) as { data?: Record<string, unknown> | null } | undefined;
		if (answer?.data == null) throw failure(out);
		return answer.data;
	},
	rest: async (host, path, signal) => {
		const out = await run(["api", "--hostname", host, "--method", "GET", path], "", signal);
		if (out.code !== 0) throw failure(out);
		return parsed(out.stdout);
	},
};

type Out = { readonly code: number | null; readonly stdout: string; readonly stderr: string };

function run(args: readonly string[], input: string, signal?: AbortSignal): Promise<Out> {
	return new Promise((resolve, reject) => {
		const child = spawn("gh", args, {
			env: {
				...process.env,
				PATH: [process.env.PATH ?? "", ...PLACES].join(delimiter),
				GH_PROMPT_DISABLED: "1",
				GH_NO_UPDATE_NOTIFIER: "1",
				NO_COLOR: "1",
			},
			stdio: ["pipe", "pipe", "pipe"],
			timeout: TIMEOUT_MS,
			...(signal === undefined ? {} : { signal }),
		});
		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8").on("data", (text: string) => {
			stdout += text;
		});
		child.stderr.setEncoding("utf8").on("data", (text: string) => {
			stderr += text;
		});
		child.on("error", (error: NodeJS.ErrnoException) =>
			reject(error.code === "ENOENT" ? new GhError({ kind: "no-gh", detail: "gh is not installed" }) : error),
		);
		child.on("close", (code) => resolve({ code, stdout, stderr }));
		// A child that ended before reading its input: its exit says why.
		child.stdin.on("error", () => undefined);
		child.stdin.end(input);
	});
}

function failure({ code, stderr, stdout }: Out): GhError {
	const signedOut = code === 4 || /gh auth login|HTTP 401|Bad credentials/i.test(stderr);
	const said = (parsed(stdout) as { errors?: { message?: string }[] } | undefined)?.errors?.[0]?.message;
	const detail = said ?? (stderr.trim().split("\n")[0] || "GitHub did not answer in time");
	return new GhError({ kind: signedOut ? "signed-out" : "failed", detail });
}

function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}
