// The git repository a folder is of, by its remote: read from the files in its `.git` alone, nothing is run. Pure, but
// for `readRepo`, which takes how a file is read.

/**
 * `url` as every way to write it is one: host and path, without protocol, user, password, port or `.git`. A path on the
 * machine itself names nothing elsewhere: `undefined`.
 */
export function repoOf(url: string): string | undefined {
	const text = url.trim();
	const long = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d*)?\/(.+)$/i.exec(text);
	const short = long === null ? /^(?:[^@/:]+@)?([^/:]{2,}):(?!\/\/)(.+)$/.exec(text) : null;
	const [, host, path] = long ?? short ?? [];
	if (host === undefined || path === undefined || /^file:/i.test(text)) return undefined;
	const clean = path
		.replace(/[?#].*$/, "")
		.replace(/^\/+|\/+$/g, "")
		.replace(/\.git$/i, "");
	return clean === "" ? undefined : `${host.toLowerCase()}/${clean.toLowerCase()}`;
}

/** The repository a git config names: its `origin`, else its one remote. */
export function repoIn(config: string): string | undefined {
	const remotes = new Map<string, string>();
	let remote: string | undefined;
	for (const line of config.split(/\r?\n/)) {
		const head = /^\s*\[([^\]]*)\]/.exec(line);
		if (head !== null) remote = /^remote\s+"(.*)"$/.exec(head[1]!.trim())?.[1];
		const url = /^\s*url\s*=\s*(.+?)\s*$/i.exec(line)?.[1];
		if (remote !== undefined && url !== undefined && !remotes.has(remote)) remotes.set(remote, url);
	}
	const url = remotes.get("origin") ?? (remotes.size === 1 ? [...remotes.values()][0] : undefined);
	return url === undefined ? undefined : repoOf(url);
}

/** The repository `folder` is the top of, a worktree's too; `read` answers a file's text, or `undefined`. */
export async function readRepo(
	folder: string,
	read: (path: string) => Promise<string | undefined>,
): Promise<string | undefined> {
	const config = await read(`${folder}/.git/config`);
	if (config !== undefined) return repoIn(config);
	// A worktree's `.git` is a file naming its own part of the repository, which names the shared one.
	const own = /^gitdir:\s*(.+)$/m.exec((await read(`${folder}/.git`)) ?? "")?.[1]?.trim();
	if (own === undefined) return undefined;
	const at = under(folder, own);
	const common = (await read(`${at}/commondir`))?.trim();
	const shared = await read(`${common === undefined ? at : under(at, common)}/config`);
	return shared === undefined ? undefined : repoIn(shared);
}

const under = (folder: string, path: string) => (path.startsWith("/") ? path : `${folder}/${path}`);
