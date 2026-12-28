// What a shell command line runs that matters as proof: its checks, with how each ended as far as the line's exit code
// says it, and what changes files. By rule alone. Whatever a line's shape leaves open is unknown, never passed.
//
// The rules for what a check is, and for looking past what only wraps a command, are adapted from superego
// (https://github.com/githubnext/superego, `profiles/lead/intent.ts` and `proof.ts`), Copyright (c) 2026 GitHub Next,
// MIT: see LICENSE-superego.

import {
	graver,
	isOff,
	MANAGED,
	MANAGER,
	NODE_TESTS,
	PASSED_ON,
	PROGRAMS,
	RUNNERS,
	read,
	SCRIPT as SCRIPT_OPTIONS,
	SHELL,
	SSH,
	SWAYING,
	sways,
	TARGETS,
	TELLS,
	TOOLS as TOOL_OPTIONS,
	UNITTEST,
	VERBS as VERB_OPTIONS,
	WRAPPERS,
} from "./check-options.ts";
import type { CheckKind, Unknown } from "./contract.ts";

/** How a command ended: with this exit code, or nobody can say, and why. */
export type End = { readonly exit: number } | { readonly why: Unknown };

/** A check a line runs. `base`: what runs, without what narrows it; `word`: the name of its tool or script. */
export type Check = {
	readonly type: "check";
	readonly kind: CheckKind;
	readonly command: string;
	readonly base: string;
	readonly word: string;
	readonly folder: string;
	readonly end: End;
};
/** Files were changed, or may have been. */
export type Change = { readonly type: "change"; readonly sure: boolean };

/** How deep a line inside another (`bash -c "…"`) is looked into. */
const DEPTH = 4;
/** And how deep quotes and brackets inside each other are followed. */
const NESTED = 50;

type Joint = "&&" | "||" | "|" | ";" | "&";
/** One command of a line; `joint`: what stands between it and the next. */
type Part = {
	readonly words: string[];
	readonly writes: string[];
	/** Lines run inside it: `$(…)`. */
	readonly inner: string[];
	/** Text it is given on its input. */
	fed: boolean;
	joint: Joint;
};

const SHAPED = new Set(
	"if then else elif fi for while until do done case esac function select { } ! coproc".split(" "),
);

/** Where the bracket opened before `from` closes, quotes respected; the line's end when it doesn't. */
function closing(line: string, from: number, within = 0): number {
	if (within > NESTED) return line.length;
	let depth = 1;
	for (let at = from; at < line.length; at++) {
		const c = line[at]!;
		if (c === "\\") at++;
		else if (c === "'") at = until(line, at + 1, "'");
		else if (c === '"') at = quoted(line, at + 1, within + 1);
		else if (c === "(") depth++;
		else if (c === ")" && --depth === 0) return at;
	}
	return line.length;
}
const until = (line: string, from: number, what: string) => {
	const end = line.indexOf(what, from);
	return end < 0 ? line.length : end;
};
/** Where the double quote opened before `from` closes. */
function quoted(line: string, from: number, within = 0): number {
	if (within > NESTED) return line.length;
	for (let at = from; at < line.length; at++) {
		if (line[at] === "\\") at++;
		else if (line[at] === '"') return at;
		else if (line.startsWith("$(", at)) at = closing(line, at + 2, within + 1);
	}
	return line.length;
}

/** `line` as its commands; `odd`: its shape (a loop, a condition, a group) says more than a list of commands can. */
export function split(line: string): { readonly parts: readonly Part[]; readonly odd: boolean } {
	const parts: Part[] = [];
	let odd = false;
	let part: Part = { words: [], writes: [], inner: [], fed: false, joint: ";" };
	let word = "";
	let inWord = false;
	let target: "file" | "input" | "heredoc" | undefined;
	const heredocs: string[] = [];
	const add = (text: string) => {
		word += text;
		inWord = true;
	};
	const endWord = () => {
		if (inWord) {
			if (target === "heredoc") heredocs.push(word);
			else if (target === "file") part.writes.push(word);
			else if (target === undefined) {
				if (part.words.length === 0 && SHAPED.has(word)) odd = true;
				else part.words.push(word);
			}
			target = undefined;
		}
		word = "";
		inWord = false;
	};
	const endPart = (joint: Joint) => {
		endWord();
		if (part.words.length > 0 || part.writes.length > 0 || part.inner.length > 0) {
			part.joint = joint;
			parts.push(part);
		}
		part = { words: [], writes: [], inner: [], fed: false, joint: ";" };
	};
	/** Takes the `$(…)`, `` `…` `` or `${…}` at `at` in, and answers its last place. */
	const inserted = (at: number): number => {
		const c = line[at]!;
		if (c === "`") {
			const end = until(line, at + 1, "`");
			part.inner.push(line.slice(at + 1, end));
			add("$(…)");
			return end;
		}
		if (line[at + 1] === "{") {
			const end = until(line, at, "}");
			add(line.slice(at, end + 1));
			return end;
		}
		const end = closing(line, at + 2);
		if (line[at + 2] !== "(") part.inner.push(line.slice(at + 2, end));
		add("$(…)");
		return end;
	};
	for (let at = 0; at < line.length; at++) {
		const c = line[at]!;
		const next = line[at + 1];
		if (c === "'") {
			const end = until(line, at + 1, "'");
			add(line.slice(at + 1, end));
			at = end;
		} else if (c === '"') {
			add("");
			const end = quoted(line, at + 1);
			for (at++; at < end; at++) {
				if (line[at] === "\\") {
					at++;
					if (line[at] !== "\n") add(line[at] ?? "");
				} else if (line[at] === "`" || (line[at] === "$" && /[({]/.test(line[at + 1] ?? ""))) at = inserted(at);
				else add(line[at]!);
			}
			at = end;
		} else if (c === "\\") {
			at++;
			if (next !== "\n" && next !== undefined) add(next);
		} else if (c === "`" || (c === "$" && (next === "(" || next === "{"))) at = inserted(at);
		else if (c === "#" && !inWord) at = until(line, at, "\n") - 1;
		else if ((c === "<" || c === ">") && next === "(") {
			const end = closing(line, at + 2);
			part.inner.push(line.slice(at + 2, end));
			add("(…)");
			at = end;
		} else if (c === ">" || c === "<" || (c === "&" && next === ">")) {
			// The number before it is a file descriptor's.
			if (/^\d+$/.test(word)) {
				word = "";
				inWord = false;
			} else endWord();
			const sign = /^(?:&>>?|<<<|<<-?|<>|<&|<|>>|>&|>\||>)/.exec(line.slice(at))![0];
			at += sign.length - 1;
			if (sign.endsWith("&") && /^[\d-]/.test(line.slice(at + 1)))
				at += /^[\d-]+/.exec(line.slice(at + 1))![0].length;
			else target = sign === "<<" || sign === "<<-" ? "heredoc" : sign.startsWith("<") ? "input" : "file";
			if (sign.startsWith("<<")) part.fed = true;
		} else if (c === "\n") {
			const before = part.words.length === 0 && !inWord ? parts.at(-1)?.joint : undefined;
			// `&&`, `||` and `|` go on in the next line.
			if (before === undefined || before === ";" || before === "&") endPart(";");
			for (let name = heredocs.shift(); name !== undefined; name = heredocs.shift()) {
				for (;;) {
					const end = until(line, at + 1, "\n");
					const text = line.slice(at + 1, end);
					at = end;
					if (text.trim() === name || end >= line.length) break;
				}
			}
		} else if (c === ";" || c === "&" || c === "|") {
			const two = line.slice(at, at + 2);
			if (two === ";;") odd = true;
			if (two === "&&" || two === "||") endPart(two);
			else endPart(c);
			if (two === "&&" || two === "||" || two === "|&" || two === ";;") at++;
		} else if (c === "(" || c === ")") {
			odd = true;
			endPart(";");
		} else if (/\s/.test(c)) endWord();
		else add(c);
	}
	endPart(";");
	return { parts, odd };
}

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const ASSIGNED = /^[A-Za-z_]\w*\+?=/;

/** Whether a command can hardly be what a line failed by: it only sets the scene, or passes text on. */
const HARMLESS = new Set(
	"cd pushd popd export unset set shopt echo printf true : pwd mkdir source . umask ulimit sleep date tail head cat tee wc".split(
		" ",
	),
);
const isHarmless = ({ words, inner }: Part) => {
	const own = words.filter((word) => !ASSIGNED.test(word));
	return own.length === 0 ? inner.length === 0 : HARMLESS.has(own[0]!);
};
/** What ends or changes the shell itself, so that what stands after it may never have run. */
const LEAVES = new Set(["exit", "return", "exec", "trap", "alias", "eval", "break", "continue"]);
const leaves = ({ words }: Part) => LEAVES.has(words[0] ?? "") && !(words[0] === "exec" && words.length > 1);

/** How each of `parts` ended, as far as the line's own end says it. */
function endsOf(parts: readonly Part[], end: End): readonly End[] {
	if ("why" in end) return parts.map(() => end);
	const { exit } = end;
	/** What the shell was told with `set` before each part. */
	let stops = false;
	let pipefail = false;
	const found: End[] = [];
	const lines: { from: number; to: number; stops: boolean; pipefail: boolean }[] = [];
	for (let from = 0; from < parts.length; ) {
		let to = from;
		while (to < parts.length - 1 && parts[to]!.joint !== ";" && parts[to]!.joint !== "&") to++;
		lines.push({ from, to, stops, pipefail });
		for (const { words } of parts.slice(from, to + 1)) {
			if (words[0] !== "set") continue;
			for (const [index, word] of words.entries()) {
				if (!/^[-+]\w/.test(word)) continue;
				const on = word.startsWith("-");
				if (word.includes("e")) stops = on;
				if (word.endsWith("o") && words[index + 1] === "pipefail") pipefail = on;
				if (word.endsWith("o") && words[index + 1] === "errexit") stops = on;
			}
		}
		from = to + 1;
	}
	/** The commands whose failure would be the line's. */
	const causes: number[] = [];
	for (const [index, line] of lines.entries()) {
		const isLast = index === lines.length - 1;
		let { to } = line;
		// `|| exit 1`: a failure still ends as one.
		const [tail, before] = [parts[to]!, parts[to - 1]];
		const guarded =
			to > line.from &&
			before?.joint === "||" &&
			(tail.words[0] === "false" || (tail.words[0] === "exit" && tail.words[1] !== "0"));
		if (guarded) to--;
		const own = parts.slice(line.from, to + 1);
		const hasOr = own.slice(0, -1).some(({ joint }) => joint === "||");
		const lastAnd = own.slice(0, -1).findLastIndex(({ joint }) => joint !== "|") + 1 + line.from;
		for (let at = line.from; at <= line.to; at++) {
			const why = ((): Unknown | undefined => {
				if (at > to) return "shape";
				if (parts[line.to]!.joint === "&") return "background";
				if (hasOr) return "or";
				if (parts.slice(0, at).some(leaves)) return "shape";
				if (!isLast && !guarded && !(line.stops && at >= lastAnd)) return "next";
				if (at < to && parts[at]!.joint === "|" && !line.pipefail) return "pipe";
				return undefined;
			})();
			found.push(why === undefined ? end : { why });
			if (why === undefined && !isHarmless(parts[at]!)) causes.push(at);
		}
	}
	if (exit === 0) return found;
	if (exit === 126 || exit === 127) return parts.map(() => ({ why: "notStarted" }));
	if (exit === 124 || exit > 128) return parts.map(() => ({ why: "noEnd" }));
	return found.map((each, at) =>
		"why" in each || (causes.length === 1 && causes[0] === at) ? each : { why: "several" },
	);
}

/** What runs the rest of its words as a command once their first is one of these; `WRAPPERS` does so always. */
const RUNS: Readonly<Record<string, readonly string[]>> = {
	uv: ["run"],
	poetry: ["run"],
	pipenv: ["run"],
	op: ["run"],
	bundle: ["exec"],
	mise: ["exec", "x"],
	npm: ["exec", "x"],
	pnpm: ["exec", "dlx"],
	yarn: ["exec", "dlx"],
	bun: ["x"],
};
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);

/** `words` from the first that is no option. */
function past(words: readonly string[], valued: readonly string[] = []): readonly string[] {
	let at = 0;
	while (at < words.length && words[at]!.startsWith("-") && words[at] !== "-") {
		if (words[at] === "--") return words.slice(at + 1);
		at += valued.includes(words[at]!) ? 2 : 1;
	}
	return words.slice(at);
}

type Inside = {
	/** None: what wraps it doesn't run it. */
	readonly words: readonly string[];
	/** A whole line it hands to a shell. */
	readonly line?: string;
	/** What its wrapping leaves open where it ended with 0. */
	readonly why?: Unknown | undefined;
};

/** A command without what only wraps it. */
export function unwrap(all: readonly string[]): Inside {
	let words = all;
	let why: Unknown | undefined;
	for (;;) {
		while (words.length > 0 && ASSIGNED.test(words[0]!)) {
			if (SWAYING.test(words[0]!)) why = "option";
			words = words.slice(1);
		}
		const [first, ...args] = words;
		if (first === undefined) return { words };
		const known = base(first);
		const name = known === "gtimeout" ? "timeout" : known === "pnpx" || known === "bunx" ? "npx" : known;
		const isRunner = Object.hasOwn(RUNS, name) && RUNS[name]!.includes(args[0] ?? "");
		if (Object.hasOwn(WRAPPERS, name) || isRunner) {
			const {
				isNone,
				why: own,
				rest,
			} = isRunner ? read(args.slice(1), RUNNERS, true) : read(args, WRAPPERS[name]!, true);
			if (isNone) return { words: [] };
			// Without input some run nothing, and say 0.
			why = graver(graver(why, own), name === "xargs" ? "empty" : undefined);
			words = name === "timeout" ? rest.slice(1) : rest;
			continue;
		}
		if (SHELLS.has(name)) {
			const at = args.findIndex((arg) => /^-\w*c$/.test(arg));
			const line = at < 0 ? undefined : past(args.slice(at + 1), ["-o", "-O"])[0];
			if (line !== undefined) {
				const { isNone, why: own } = read(args.slice(0, args.indexOf(line)), SHELL);
				return isNone ? { words: [] } : { words, line, why: graver(why, own) };
			}
		}
		if (name === "ssh") {
			const { isNone, why: own, rest } = read(args, SSH, true);
			if (isNone) return { words: [] };
			if (rest.length > 1) return { words, line: rest.slice(1).join(" "), why: graver(why, own) };
		}
		return { words, why };
	}
}

type Kinds = Readonly<Record<string, CheckKind>>;
const kinds = (kind: CheckKind, names: string): Kinds =>
	Object.fromEntries(names.split(" ").map((name) => [name, kind]));

/** Programs that check, whatever they are given. */
const TOOLS: Kinds = {
	...kinds("tests", "vitest jest mocha ava tap uvu pytest py.test tox nox rspec phpunit pest bats ctest"),
	...kinds("types", "tsc tsgo vue-tsc svelte-check mypy pyright"),
	...kinds("lint", "eslint oxlint stylelint shellcheck swiftlint rubocop flake8 pylint actionlint hadolint"),
};
/** Programs that check with one of these as their first word. */
const VERBS: Readonly<Record<string, Kinds>> = {
	playwright: { test: "pages" },
	cypress: { run: "pages" },
	karma: { start: "tests" },
	biome: kinds("lint", "check lint ci"),
	"golangci-lint": { run: "lint" },
	ruff: { check: "lint" },
	cargo: { test: "tests", nextest: "tests", check: "types", clippy: "lint" },
	go: { test: "tests", vet: "lint" },
	deno: { test: "tests", check: "types", lint: "lint" },
	swift: { test: "tests" },
	dotnet: { test: "tests" },
	mix: { test: "tests" },
	rails: { test: "tests", spec: "tests" },
	flutter: { test: "tests", analyze: "lint" },
	dart: { test: "tests", analyze: "lint" },
	"pre-commit": { run: "lint" },
};
const MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const MANAGER_VALUED = ["-w", "--workspace", "--prefix", "-C", "--dir", "--cwd", "--filter", "-F"];
/** With one of these a check only says something of itself. */
const NO_RUN = new Set(
	"--help -h --version --list --listTests --collect-only --showConfig --print-config --dry-run --init".split(" "),
);

const SCRIPT = /\.(?:sh|bash|zsh|[cm]?[jt]sx?|py|rb)$/;

/** What a script does that is only named after a check: `test:setup`. */
const NO_CHECK =
	/^(?:setup|clean|build|prepare|install|init|reset|seed|generate|gen|up|down|start|stop|serve|list|help|report|update)$/;

/** What a script or target of a project checks, by its name: `test:unit`, `check`, `scripts/lint.sh`. */
function kindOfScript(name: string): CheckKind | undefined {
	const whole = base(name).toLowerCase();
	const bare = whole.replace(SCRIPT, "");
	const [head = "", ...rest] = bare.split(/[:._-]/);
	if (rest.some((each) => NO_CHECK.test(each))) return undefined;
	if (["e2e", "smoke"].includes(head)) return "pages";
	if (
		/^(?:tests?|specs?)$/.test(head) ||
		/^run[-_]tests?$/.test(bare) ||
		(whole !== bare && /[._-](?:test|spec)$/.test(bare))
	)
		return rest.some((each) => /^(?:pages?|e2e|browser|ui|smoke)$/.test(each)) ? "pages" : "tests";
	if (/^(?:typecheck|type-check|types|tsc)(?:$|[:._-])/.test(bare)) return "types";
	if (head === "lint") return "lint";
	return ["check", "checks", "verify", "validate", "ci"].includes(head) ? "project" : undefined;
}

type Known = {
	readonly kind: CheckKind;
	readonly word: string;
	/** How many of the words say what runs, the rest what it runs on. */
	readonly runs: number;
	/** What its options leave open where it ended with 0. */
	readonly why?: Unknown | undefined;
};

/** What check `words` runs; `undefined`: none. */
function checkIn(words: readonly string[], where: Where): Known | undefined {
	const [first, ...args] = words;
	if (first === undefined || args.some((arg) => NO_RUN.has(arg))) return undefined;
	const name = base(first);
	const at = (rest: readonly string[]) => words.length - rest.length;
	/** A project's own script or file, which gets `given`. */
	const script = (
		kind: CheckKind,
		word: string,
		runs: number,
		given: readonly string[],
		options = SCRIPT_OPTIONS,
		before?: Unknown,
	) => {
		const own = read(given, options);
		const passed = read(own.after, SCRIPT_OPTIONS);
		if (own.isNone || passed.isNone) return undefined;
		const isSwayed = given.some(sways) ? "option" : undefined;
		return { kind, word, runs, why: graver(graver(before, isSwayed), graver(own.why, passed.why)) };
	};
	if (Object.hasOwn(TOOLS, name) || (name === "prettier" && args.some((arg) => arg === "--check" || arg === "-c"))) {
		const kind = TOOLS[name] ?? "lint";
		// Asked not to ask, it checks too.
		const isBoth = name === "mypy" && args.includes("--non-interactive");
		const { isNone, why, rest, after } = read(
			isBoth ? args.filter((arg) => arg !== "--install-types") : args,
			TOOL_OPTIONS[name]!,
		);
		if (isNone) return undefined;
		const verb = rest[0] ?? "";
		if (name === "vitest" && /^(?:bench|list|init)$/.test(verb)) return undefined;
		if (name === "ava" && verb === "reset-cache") return undefined;
		if (name === "tox" && /^(?:l|list|c|config|d|devenv|de|depends|q|quickstart)$/.test(verb)) return undefined;
		if (name === "swiftlint" && /^(?:rules|docs|version|generate-docs|reporters)$/.test(verb)) return undefined;
		const passed = read(after, SCRIPT_OPTIONS).why;
		const own = ((): Unknown | undefined => {
			if (isOff(args) || (name === "vitest" && /^(?:watch|dev)$/.test(verb))) return "option";
			const mayBeEmpty =
				(name === "vitest" && verb === "related") ||
				// Without a file some versions only say how they are used.
				((name === "eslint" || name === "stylelint") && rest.length + after.length === 0) ||
				(name === "ctest" && !args.includes("--no-tests=error")) ||
				(name === "uvu" && rest.length > 1);
			return mayBeEmpty ? "empty" : undefined;
		})();
		return { kind, word: name, runs: args[0] === "run" ? 2 : 1, why: graver(graver(why, passed), own) };
	}
	if (Object.hasOwn(VERBS, name)) {
		const rest = past(args[0]?.startsWith("+") === true ? args.slice(1) : args);
		const [verb = "", ...given] = rest;
		if (!Object.hasOwn(VERBS[name]!, verb)) return undefined;
		const word = `${name} ${verb}`;
		const { isNone, why, rest: on, after } = read(given, VERB_OPTIONS[name]![verb]!);
		const passed = read(after, PASSED_ON[word] ?? SCRIPT_OPTIONS);
		if (isNone || passed.isNone) return undefined;
		if (/^(?:cargo nextest|swift test)$/.test(word) && on[0] === "list") return undefined;
		if (word === "cargo nextest" && on[0] !== "run") return undefined;
		const mayBeEmpty =
			// A name to look for that no test has.
			(word === "cargo nextest" && on.length > 1) ||
			(word === "cargo test" && (on.length > 0 || passed.rest.length > 0)) ||
			(name === "go" &&
				given.some(
					(arg, index) => /^--?count=0$/.test(arg) || (/^--?count$/.test(arg) && given[index + 1] === "0"),
				)) ||
			(name === "pre-commit" && !given.some((arg) => arg === "-a" || arg === "--all-files"));
		// What stands before the verb is the program's own: seldom there, and not looked into.
		const before =
			args.slice(0, args.indexOf(verb)).some((arg) => arg.startsWith("-")) || isOff(given) ? "option" : undefined;
		const why2 = graver(graver(before, why), graver(passed.why, mayBeEmpty ? "empty" : undefined));
		return { kind: VERBS[name]![verb]!, word, runs: at(rest) + 1, why: why2 };
	}
	if (MANAGERS.has(name)) {
		const own = read(args, MANAGER, true);
		if (own.isNone) return undefined;
		let { rest, why } = own;
		if (name === "npm" && /^(?:t|tst|test)$/.test(rest[0] ?? ""))
			return script("tests", "test", at(rest) + 1, rest.slice(1), MANAGED, why);
		const isRun = rest[0] === "run" || rest[0] === "run-script";
		// npm runs a script only with `run`.
		if (!isRun && name === "npm") return undefined;
		if (isRun) {
			const next = read(rest.slice(1), MANAGER, true);
			if (next.isNone) return undefined;
			rest = next.rest;
			why = graver(why, next.why);
		}
		const [called] = rest;
		if (called === undefined) return undefined;
		const kind = kindOfScript(called);
		if (kind !== undefined) return script(kind, called, at(rest) + 1, rest.slice(1), MANAGED, why);
		const tool = isRun ? undefined : checkIn(rest, where);
		return tool && { ...tool, runs: at(rest) + tool.runs, why: graver(why, tool.why) };
	}
	const runner = name === "gmake" ? "make" : name === "gradlew" ? "gradle" : name === "mvnw" ? "mvn" : name;
	if (Object.hasOwn(TARGETS, runner)) {
		const { isNone, why, rest, after } = read(args, TARGETS[runner]!);
		const [verb = ""] = rest;
		if (isNone || TELLS.test(verb)) return undefined;
		// nx names its targets by an option.
		const named =
			runner === "nx" ? args.filter((_arg, index) => /^(?:-t|--targets?)$/.test(args[index - 1] ?? "")) : [];
		const target = [...rest, ...named].find((arg) => kindOfScript(arg.replace(/^.*:/, "")) !== undefined);
		if (target === undefined) return undefined;
		const kind = kindOfScript(target.replace(/^.*:/, ""))!;
		const isSwayed = args.some(sways) ? "option" : undefined;
		const affected =
			runner === "nx" && (verb === "affected" || (verb === "format:check" && !args.includes("--all")))
				? "empty"
				: undefined;
		const passed = read(after, SCRIPT_OPTIONS).why;
		return {
			kind,
			word: target,
			runs: args.indexOf(target) + 2,
			why: graver(graver(isSwayed, why), graver(passed, affected)),
		};
	}
	if (Object.hasOwn(PROGRAMS, name)) {
		if ((name === "node" || name === "tsx") && args.includes("--test")) {
			const { isNone, why, rest } = read(args, NODE_TESTS);
			// A file by its name has to be there; a folder or a pattern may hold no test, and then it says 0.
			const mayBeEmpty = rest.some((file) => /^[^*?[{]+\.[cm]?[jt]sx?$/.test(file)) ? undefined : "empty";
			return isNone ? undefined : { kind: "tests", word: "--test", runs: 1, why: graver(why, mayBeEmpty) };
		}
		const module = name.startsWith("python") ? args.indexOf("-m") : -1;
		const own = read(module < 0 ? args : args.slice(0, module), PROGRAMS[name]!, true);
		if (own.isNone) return undefined;
		if (module >= 0) {
			// A file before it: that one runs, and gets the rest.
			if (own.rest.length > 0) return undefined;
			const rest = args.slice(module + 1);
			if (rest[0] === "unittest") {
				const { isNone, why, rest: on } = read(rest.slice(1), UNITTEST);
				if (isNone) return undefined;
				// Without a test it said 0 before Python 3.12.
				const mayBeEmpty = on.length === 0 || on[0] === "discover" ? "empty" : undefined;
				return {
					kind: "tests",
					word: "unittest",
					runs: at(rest) + 1,
					why: graver(graver(own.why, why), mayBeEmpty),
				};
			}
			const tool = checkIn(rest, where);
			return tool && { ...tool, runs: at(rest) + tool.runs, why: graver(own.why, tool.why) };
		}
		const { rest } = own;
		const [file] = rest;
		const kind =
			file === undefined || !SCRIPT.test(file) || isTemporary(file, where) ? undefined : kindOfScript(file);
		return kind && script(kind, base(file!), at(rest) + 1, rest.slice(1), SCRIPT_OPTIONS, own.why);
	}
	const isFile = first.includes("/") || SCRIPT.test(first);
	const kind = isFile && !isTemporary(first, where) ? kindOfScript(first) : undefined;
	return kind && script(kind, name, 1, args);
}

const TEMPORARY = /^(?:\/tmp|\/private\/tmp|\/var\/folders|\/private\/var\/folders|\/dev|\$\{?TMPDIR\}?)(?:\/|$)/;
/** Where a command runs, and the folder its session works in; `""`: not known. */
export type Where = {
	readonly folder: string;
	readonly home: string;
	/** What stands around the command leaves open where it ended with 0. */
	readonly why?: Unknown | undefined;
};
const NOWHERE: Where = { folder: "", home: "" };

/** Whether `path` is nobody's work: a device, or a temporary file outside the session's own folder. */
function isTemporary(path: string, { folder, home }: Where): boolean {
	const full = folderOf(folder, path);
	return TEMPORARY.test(full) && (home === "" || (full !== home && !full.startsWith(`${home}/`)));
}

/** Text that builds and tests read all the same. */
const READ_BY_BUILDS = /^(?:requirements|constraints).*\.txt$|^CMakeLists\.txt$/i;
const TEST_FOLDER = /(?:^|\/)(?:tests?|specs?|__tests__|fixtures?|__fixtures__|snapshots?|__snapshots__|testdata)\//i;

/** Whether a change of file `path` can matter to a check. */
export function matters(path: string, where: Where = NOWHERE): boolean {
	if (isTemporary(path, where)) return false;
	if (!/\.(?:md|mdx|markdown|txt|rst|log)$/i.test(path)) return true;
	return (
		READ_BY_BUILDS.test(base(path)) ||
		TEST_FOLDER.test(path) ||
		TEST_FOLDER.test(`${where.folder.slice(where.home.length)}/`)
	);
}

/** What git does to the files in its folder. */
const GIT_CHANGES = new Set(
	"pull merge rebase cherry-pick am apply revert restore clean checkout switch stash".split(" "),
);

function gitChanges(args: readonly string[], where: Where): boolean {
	const [verb = "", ...rest] = past(args, ["-C", "-c", "--git-dir", "--work-tree"]);
	if (verb === "reset") return rest.includes("--hard");
	if (!GIT_CHANGES.has(verb)) return false;
	if (rest.some((arg) => /^(?:--check|--stat|-n|--dry-run)$/.test(arg))) return false;
	if (verb === "stash") return !/^(?:list|show|drop|clear|create)$/.test(rest[0] ?? "");
	// A new branch starts with the files as they are.
	if ((verb === "checkout" || verb === "switch") && /^-[bBcC]$/.test(rest[0] ?? "")) return rest.length > 2;
	if (verb === "restore" && rest.some((arg) => arg === "--staged" || arg === "-S")) return false;
	const files =
		verb === "restore"
			? past(rest)
			: verb === "checkout" && rest.includes("--")
				? rest.slice(rest.indexOf("--") + 1)
				: [];
	return files.length === 0 || files.some((file) => matters(file, where));
}

/** Whether `words` change files: surely (`true`), perhaps (`false`), or not (`undefined`). */
function changeIn(words: readonly string[], fed: boolean, where: Where): boolean | undefined {
	const [first, ...args] = words;
	if (first === undefined) return undefined;
	const name = base(first);
	const files = args.filter((arg) => !arg.startsWith("-"));
	const any = (which: readonly string[]) => which.some((file) => matters(file, where)) || undefined;
	switch (name) {
		case "git":
			// Often there was nothing to bring in.
			return gitChanges(args, where) ? false : undefined;
		case "rm":
		case "touch":
		case "tee":
		case "truncate":
		case "mv":
			return any(files);
		case "cp":
		case "ln":
		case "rsync":
			return any(files.slice(-1));
		case "patch":
			return true;
		case "sed":
		case "gsed":
		case "perl":
			if (args.some((arg) => /^-[a-zA-Z]*i/.test(arg) || arg.startsWith("--in-place")))
				// The expression is no file, and mostly has no ending like one.
				return (
					any(files.filter((file) => /^[^\s;]*\.\w+$/.test(file) && !/^[sy](\W).*\1/.test(file))) ??
					(files.length < 2 || undefined)
				);
			break;
		case "gofmt":
		case "prettier":
			return args.some((arg) => arg === "-w" || arg === "--write") || undefined;
		case "black":
			return !args.includes("--check") || undefined;
	}
	if (args.some((arg) => /^--(?:fix|write|apply|updateSnapshot|update-snapshots)\b/.test(arg))) return true;
	if (Object.hasOwn(TOOLS, name) && args.includes("-u")) return true;
	if ((name === "cargo" && args[0] === "fmt") || (name === "ruff" && args[0] === "format"))
		return !args.includes("--check") || undefined;
	if (MANAGERS.has(name)) {
		const [verb = "", script = ""] = past(args, MANAGER_VALUED);
		if (/^(?:install|i|ci|add|update|up|upgrade|remove|rm|uninstall)$/.test(verb)) return false;
		return /^(?:format|fmt|fix)(?:$|[:._-])/.test(verb === "run" ? script : verb) || undefined;
	}
	// Code of its own can do anything.
	if (Object.hasOwn(PROGRAMS, name) || name === "perl")
		return fed || args.some((arg) => /^(?:-e|-c|-p|--eval|-)$/.test(arg)) ? false : undefined;
	return undefined;
}

/** `to` as `cd` finds it from `folder`. */
export function folderOf(folder: string, to: string): string {
	if (/^[~$]/.test(to) || folder === "" || to === "-") return to;
	const parts: string[] = [];
	for (const each of (to.startsWith("/") ? to : `${folder}/${to}`).split("/")) {
		if (each === "..") parts.pop();
		else if (each !== "" && each !== ".") parts.push(each);
	}
	return `/${parts.join("/")}`;
}

const inQuotes = (word: string) => (/^[\w@%+=:,./$[\]{}*~^-]+$/.test(word) ? word : `'${word}'`);

/** What `line`, run at `where` and ended as `end`, did, in its order. */
export function readLine(line: string, end: End, where: Where = NOWHERE, depth = 0): readonly (Check | Change)[] {
	if (depth > DEPTH) return [];
	const text = line.trim();
	// One group around it all is what is in it.
	if (text.startsWith("(") && closing(text, 1) === text.length - 1)
		return readLine(text.slice(1, -1), end, where, depth + 1);
	const { parts, odd } = split(text);
	const ends = endsOf(parts, odd && "exit" in end ? { why: "shape" } : end);
	const found: (Check | Change)[] = [];
	const ran = "exit" in end && end.exit === 0;
	let at = where;
	for (const [index, { words: all, writes, inner, fed }] of parts.entries()) {
		const own = ends[index]!;
		for (const each of inner) found.push(...readLine(each, { why: "shape" }, at, depth + 1));
		const { words, line: whole, why } = unwrap(all);
		// Set for all that follows.
		if ((all[0] === "export" || all.every((word) => ASSIGNED.test(word))) && all.some((word) => SWAYING.test(word)))
			at = { ...at, why: "option" };
		// From here on the shell only reads.
		if (all[0] === "set" && all.some((word) => /^-[a-z]*n/.test(word) || word === "noexec"))
			at = { ...at, why: "option" };
		if (words[0] === "cd" && words[1] !== undefined) {
			at = { ...at, folder: folderOf(at.folder, words[1]) };
			continue;
		}
		if (writes.some((file) => matters(file, at)))
			found.push({ type: "change", sure: ran && !writes.every((file) => file.startsWith("$")) });
		if (whole !== undefined) {
			found.push(...readLine(whole, own, { ...at, why: graver(at.why, why) }, depth + 1));
			continue;
		}
		const change = changeIn(words, fed, at);
		if (change !== undefined) found.push({ type: "change", sure: change && ran });
		const check = checkIn(words, at);
		if (check === undefined) continue;
		const open = graver(graver(at.why, why), check.why);
		found.push({
			type: "check",
			kind: check.kind,
			word: check.word,
			command: words.map(inQuotes).join(" "),
			base: words.slice(0, check.runs).map(inQuotes).join(" "),
			folder: at.folder,
			end: "exit" in own && own.exit === 0 && open !== undefined ? { why: open } : own,
		});
	}
	return found;
}
