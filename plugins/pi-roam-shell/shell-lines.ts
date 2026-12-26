// How a named shell is spoken to. A bash reads one line per command, runs it with nothing to read, so it can't take the
// next line for itself, and says around it where it begins and ends, with its exit code and the folder it left the shell
// in. What it says stands between two control characters and starts with a word only this shell knows; nothing is
// concluded before the closing one has come, so no code is read by half.

const OPEN = "\u001e";
const BETWEEN = "\u001f";

/** The program of a shell whose word is `token`. */
export function driver(token: string): string {
	const say = (...fields: string[]) =>
		`printf '\\036%s ${fields.map(() => "%s\\037").join("")}\\036' '${token}' ${fields.join(" ")}`;
	return [
		"stty -echo -icanon min 1 time 0 -onlcr 2>/dev/null",
		// An interrupt is for the command: the shell itself goes on.
		"trap : INT",
		say("ready", '"$PWD"'),
		"while :; do",
		`	IFS=' ' read -r __pi_n __pi_line || { [ "$?" -gt 128 ] && continue; break; }`,
		'	eval "__pi_command=$__pi_line"',
		`	${say("begin", '"$__pi_n"', '"$__pi_command"')}`,
		'	eval "$__pi_command" </dev/null',
		`	${say("end", '"$__pi_n"', '"$?"', '"$PWD"')}`,
		"done",
	].join("\n");
}

/** The line that has the shell run `command` as its number `n`. */
export function lineFor(n: number, command: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what has to be written another way.
	const quoted = command.replace(/[\\'\u0000-\u001f\u007f]/g, (one) =>
		one === "\\" || one === "'" ? `\\${one}` : `\\${one.charCodeAt(0).toString(8).padStart(3, "0")}`,
	);
	return `${n} $'${quoted}'\n`;
}

/** Whether `command` can be sent: it holds none of the characters the shell speaks with. */
export const canSend = (command: string): boolean => !["\0", OPEN, BETWEEN].some((one) => command.includes(one));

/** `text` as one word for a shell on another machine, whichever it is. */
export const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

export type Said =
	| { readonly kind: "ready"; readonly folder: string }
	| { readonly kind: "begin"; readonly n: number; readonly command: string }
	| { readonly kind: "end"; readonly n: number; readonly exit: string; readonly folder: string }
	| { readonly kind: "text"; readonly text: string };

/** The most that is held back for a closing character: longer than any command. */
const HELD_MAX = 200_000;

/** Parts what a shell prints into its commands' output and what it says itself. */
export class Listener {
	readonly #start: string;
	#held = "";

	constructor(token: string) {
		this.#start = `${OPEN}${token} `;
	}

	take(text: string): Said[] {
		const said: Said[] = [];
		const print = (piece: string) => {
			if (piece !== "") said.push({ kind: "text", text: piece });
		};
		let rest = this.#held + text;
		this.#held = "";
		for (;;) {
			const from = rest.indexOf(this.#start);
			if (from === -1) {
				// Its beginning may have come, and the rest of it not yet.
				const last = rest.lastIndexOf(OPEN);
				const isCut = last !== -1 && this.#start.startsWith(rest.slice(last));
				print(isCut ? rest.slice(0, last) : rest);
				this.#held = isCut ? rest.slice(last) : "";
				return said;
			}
			print(rest.slice(0, from));
			const after = from + this.#start.length;
			const to = rest.indexOf(OPEN, after);
			if (to === -1) {
				this.#held = rest.length - from > HELD_MAX ? "" : rest.slice(from);
				return said;
			}
			const [kind, ...fields] = rest.slice(after, to).split(BETWEEN);
			if (kind === "ready") said.push({ kind, folder: fields[0] ?? "" });
			else if (kind === "begin") said.push({ kind, n: Number(fields[0]), command: fields[1] ?? "" });
			else if (kind === "end")
				said.push({ kind, n: Number(fields[0]), exit: fields[1] ?? "", folder: fields[2] ?? "" });
			rest = rest.slice(to + 1);
		}
	}
}
