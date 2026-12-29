// Where an agent that a harness starts works: in the harness's folder, one it names, or a git worktree with a branch of its
// own. A worktree is made from the last commit and never merged or removed here. Runs on the machine the harness works on.

/** Runs `/bin/sh -c script sh ...args` there; rejects only where it can't run at all. */
export type Shell = (
	script: string,
	args: readonly string[],
) => Promise<{ readonly code: number; readonly out: string; readonly err: string }>;

/** The part of a path that says a folder is one of ours. */
const OURS = "/.pi-harnesses/worktrees/";
export const isOurs = (folder: string): boolean => folder.includes(OURS);

export type Worktree = {
	readonly folder: string;
	/** Its top, where the folder is one below it. */
	readonly top: string;
	readonly branch: string;
	readonly commit: string;
	/** How many changes in the folder it was made from aren't in it, as they aren't committed. */
	readonly left: number;
};

/** Each folder's real path, where links lead; `""`: there is none. `~` is the person's home. */
const REAL = `
for one do
	case $one in "~") one=$HOME ;; "~/"*) one=$HOME/\${one#"~/"} ;; esac
	(CDPATH= cd -- "$one" 2>/dev/null && pwd -P) || echo
done`;

export async function realFolders(shell: Shell, folders: readonly string[]): Promise<string[]> {
	const { out } = await shell(REAL, folders);
	const lines = out.split("\n");
	return folders.map((_, at) => lines[at] ?? "");
}

/** Whether `one` is `folder` or in it. */
export const isWithin = (folder: string, one: string): boolean =>
	one === folder || one.startsWith(folder.endsWith("/") ? folder : `${folder}/`);

/** Whether who works in one of them may change files of the other. */
export const overlap = (one: string, other: string): boolean => isWithin(one, other) || isWithin(other, one);

/** No hook of the repository and no watcher of its settings runs: a harness could have written it to get around asking. */
const GIT = "git -c core.hooksPath=/dev/null -c core.fsmonitor=false";
/** Exit 3: no git repository, or none with a commit. */
const MAKE = `
cd -- "$1" || exit 1
commit=$(${GIT} rev-parse --verify --short HEAD 2>/dev/null) || exit 3
common=$(cd "$(${GIT} rev-parse --git-common-dir)" && pwd -P) || exit 3
prefix=$(${GIT} rev-parse --show-prefix)
repo=$(basename "$(dirname "$common")" | tr -c 'A-Za-z0-9._\\n-' '-')
base=$HOME${OURS}$repo-$(printf %s "$common" | cksum | cut -d ' ' -f 1)
left=$(${GIT} status --porcelain | wc -l)
mkdir -p "$base" || exit 1
n=1
while [ $n -lt 100 ]; do
	slug=$2; [ $n -gt 1 ] && slug=$2-$n
	branch=harness/$slug
	if [ ! -e "$base/$slug" ] && ! ${GIT} show-ref --verify --quiet "refs/heads/$branch"; then
		${GIT} worktree add -q -b "$branch" "$base/$slug" HEAD >&2 || exit 1
		folder=$base/$slug
		[ -n "$prefix" ] && [ -d "$folder/$prefix" ] && folder=$folder/\${prefix%/}
		printf '%s\\n' "$base/$slug" "$folder" "$branch" "$commit" "$left"
		exit 0
	fi
	n=$((n + 1))
done
echo "too many worktrees of that name" >&2
exit 1`;

/** A worktree for the agent `name`, of the repository `folder` is in; `undefined`: there is none, or none with a commit. */
export async function makeWorktree(shell: Shell, folder: string, name: string): Promise<Worktree | undefined> {
	const slug = name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	const { code, out, err } = await shell(MAKE, [folder, slug || "agent"]);
	if (code === 3) return undefined;
	const [top = "", place = "", branch = "", commit = "", left = "0"] = out.trimEnd().split("\n");
	if (code !== 0 || place === "") throw new Error(`git made no worktree: ${err.trim().slice(-500) || `exit ${code}`}`);
	return { top, folder: place, branch, commit, left: Number(left.trim()) || 0 };
}

/** Takes back a worktree no agent was started in. One with anything new in it stays. */
export async function takeBack(shell: Shell, folder: string, { top, branch }: Worktree): Promise<void> {
	await shell(`cd -- "$1" && ${GIT} worktree remove "$2" && ${GIT} branch -q -d "$3"`, [folder, top, branch]);
}

/** The branch and the top folder of the worktree `folder` is in, as they are now. */
export async function worktreeAt(shell: Shell, folder: string): Promise<{ branch: string; top: string } | undefined> {
	const { code, out } = await shell(`cd -- "$1" && ${GIT} rev-parse --show-toplevel && ${GIT} branch --show-current`, [
		folder,
	]);
	const [top = "", branch = ""] = out.trimEnd().split("\n");
	return code === 0 && top !== "" ? { top, branch } : undefined;
}
