// What a key may be called and how long its parts are: the same for the page, the server and the agents' tools.

/** A name is an environment variable's. */
export const NAME_PATTERN = "^[A-Za-z_][A-Za-z0-9_]*$";
export const NAME_MAX = 200;
export const ABOUT_MAX = 500;

/** The longest value, in bytes: Pi's vault takes no more. */
export const VALUE_MAX = 64 * 1024;

/**
 * The shortest value, without its spaces: a shorter one can't be hidden reliably. In base64 only the characters in its
 * middle are its own, and of fewer than 8 characters too few are left to tell them from other text.
 */
export const VALUE_MIN = 8;

/**
 * What no one sees in a value: control characters, zero width and direction marks, soft hyphens. A paste from a web page
 * or a chat brings them along, and the key doesn't work with them. A tab and a line break are no such character.
 */
export const UNSEEN = /(?![\t\n])[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** A key file's first and last line: the same in every key, so no secret. */
export const FRAME = /^-----(BEGIN|END) [A-Z0-9 ]+-----$/;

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
	const text = value.replace(/\r\n?/g, "\n").trim();
	return text.includes("\n") ? `${text}\n` : text;
}

/** Why a tidied `value` can't be kept; `undefined`: it can. */
export function wrongValue(value: string): "short" | "long" | "unseen" | undefined {
	// First: a pasted mark is what is wrong, whatever is left without it.
	if (value.search(UNSEEN) !== -1) return "unseen";
	const secret = value.split("\n").filter((line) => !FRAME.test(line.trim()));
	// In its shortest form: a program may print an accented letter as one character that was saved as two.
	if (secret.join("").replace(/\s/g, "").normalize("NFC").length < VALUE_MIN) return "short";
	if (new TextEncoder().encode(value).length > VALUE_MAX) return "long";
	return undefined;
}

// Logins and notes.
export const TITLE_MAX = 200;
export const LINE_MAX = 2000;
export const PASSWORD_MAX = 1000;
export const NOTE_MAX = 50_000;

/** A title in one line, as it is kept. */
export const titled = (title: string): string => title.replace(/\s+/g, " ").trim();

/** Whether a website or a user name can be kept: one line, with no characters no one sees. */
export const plainLine = (line: string): boolean => !line.includes("\n") && line.search(UNSEEN) === -1;

/** Whether a login's `password` can be hidden in a command's output, and so be given to one; else why not. */
export function hiddenAs(password: string): "ok" | "none" | "short" | "unseen" {
	if (password === "") return "none";
	const wrong = wrongValue(password);
	// Never too long: a password is much shorter than a value may be.
	return wrong === undefined || wrong === "long" ? "ok" : wrong;
}

/** The variables a command gets of a login that is called `name` for agents. */
export const variablesOf = (name: string) =>
	({ username: `${name}_USERNAME`, password: `${name}_PASSWORD`, website: `${name}_URL` }) as const;

/** Why `name` can't be a login's name for agents: as `wrongName`, for itself and the variables made of it. */
export function wrongLoginName(name: string): "form" | "taken" | undefined {
	for (const each of [name, ...Object.values(variablesOf(name))]) {
		const wrong = wrongName(each);
		if (wrong !== undefined) return wrong;
	}
	return undefined;
}

/** A name for agents made of a login's title: "Shop admin" is `SHOP_ADMIN`; empty when nothing of it can be used. */
export function nameFrom(title: string): string {
	const plain = title.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
	return plain
		.replace(/[^A-Z0-9]+/g, "_")
		.replace(/^[_0-9]+|_+$/g, "")
		.slice(0, 40)
		.replace(/_+$/, "");
}
