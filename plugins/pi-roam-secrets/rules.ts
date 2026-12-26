// What a key may be called and how long its parts are: the same for the page, the server and the agents' tools.

/** A name is an environment variable's. */
export const NAME_PATTERN = "^[A-Za-z_][A-Za-z0-9_]*$";
export const NAME_MAX = 200;
export const ABOUT_MAX = 500;

/** The longest value, in bytes: Pi's vault takes no more. */
export const VALUE_MAX = 64 * 1024;

/** The shortest value: a shorter one can't be told apart in a command's output, so it couldn't be hidden there. */
export const VALUE_MIN = 4;

/** The most places one key is kept to. */
export const PLACES_MAX = 100;

/** Names that would change how the command itself runs instead of handing it a key. */
const TAKEN =
	/^(PATH|HOME|SHELL|USER|LOGNAME|PWD|OLDPWD|IFS|ENV|BASH_ENV|BASH_FUNC_.*|SHELLOPTS|BASHOPTS|PS4|PROMPT_COMMAND|TMPDIR|TERM|LANG|LC_.*|LD_.*|DYLD_.*|NODE_OPTIONS|PYTHONSTARTUP|PYTHONPATH|PERL5OPT|RUBYOPT|GIT_SSH_COMMAND)$/i;

/** Why `name` can't name a key: its form, or a name the system uses; `undefined`: it can. */
export function wrongName(name: string): "form" | "taken" | undefined {
	if (name.length > NAME_MAX || !new RegExp(NAME_PATTERN).test(name)) return "form";
	return TAKEN.test(name) ? "taken" : undefined;
}

/**
 * `value` as it is kept: what a paste brought along at its ends goes. A key of several lines keeps one line break at
 * its end: programs refuse a private key without it.
 */
export function tidied(value: string): string {
	const text = value.replaceAll("\r\n", "\n").trim();
	return text.includes("\n") ? `${text}\n` : text;
}

/** Why a tidied `value` can't be kept; `undefined`: it can. */
export function wrongValue(value: string): "short" | "long" | "binary" | undefined {
	if (value.length < VALUE_MIN) return "short";
	if (new TextEncoder().encode(value).length > VALUE_MAX) return "long";
	// An environment variable ends at its first zero byte.
	return value.includes("\0") ? "binary" : undefined;
}
