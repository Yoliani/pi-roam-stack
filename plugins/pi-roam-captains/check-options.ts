// What the options of the known checks do to their exit code. A 0 counts as passed only when each option of the command
// is listed here as one that leaves it its meaning; one nobody listed makes it unknown. So a list that lacks an option
// costs an "unknown", never a false "passed".

import type { Unknown } from "./contract.ts";

/**
 * Options by what they do: `safe`, 0 still says that it passed; `empty`, it is also 0 when nothing was there to check;
 * `none`, it checks nothing at all; `doubt`, as one not listed, but known to take a value. `-x=`: a value follows, or
 * stands in the same word; `--x*`: all that begin so. `single`: one dash begins a whole name (`-run`), not letters.
 */
type Spec = {
	readonly safe?: string;
	readonly empty?: string;
	readonly none?: string;
	readonly doubt?: string;
	readonly single?: boolean;
};
type Sort = "safe" | "empty" | "none" | "doubt";
type Known = { readonly sort: Sort; readonly valued: boolean };
export type Options = {
	readonly names: ReadonlyMap<string, Known>;
	readonly starts: readonly (readonly [string, Known])[];
	readonly single: boolean;
};

/** An option's name as it is looked up: `--testTimeout` is `--test-timeout`; a letter keeps its case. */
function keyOf(name: string, single: boolean): string {
	const bare = name.replace(/^--?/, "");
	return name.startsWith("--") || (single && bare.length > 2)
		? `--${bare.toLowerCase().replaceAll("-", "")}`
		: `-${bare}`;
}

function made({ single = false, ...lists }: Spec): Options {
	const names = new Map<string, Known>();
	const starts: [string, Known][] = [];
	for (const sort of ["safe", "empty", "none", "doubt"] as const)
		for (const each of (lists[sort] ?? "").split(/\s+/).filter((one) => one !== "")) {
			const known = { sort, valued: each.endsWith("=") };
			if (each.endsWith("*")) starts.push([keyOf(each.slice(0, -1), single), known]);
			else names.set(keyOf(each.replace(/=$/, ""), single), known);
		}
	return { names, starts, single };
}

const both = (one: Options, other: Options): Options => ({
	names: new Map([...other.names, ...one.names]),
	starts: [...one.starts, ...other.starts],
	single: one.single,
});

/** What the options among some words come to. `isNone`: nothing is checked; `why`: what 0 leaves open. */
export type Read = {
	readonly isNone: boolean;
	readonly why?: Unknown | undefined;
	/** The words that are no option and no option's value; or, read up to the first of them, it and all after it. */
	readonly rest: readonly string[];
	/** What stands after `--`. */
	readonly after: readonly string[];
};

/** The graver of two reasons. */
export const graver = (one: Unknown | undefined, other: Unknown | undefined) =>
	one === "option" ? one : (other ?? one);

/** Reads the options in `words`; `upTo`: up to the first word that is none, as a program does that runs the others. */
export function read(words: readonly string[], options: Options, upTo = false): Read {
	let isNone = false;
	let why: Unknown | undefined;
	const rest: string[] = [];
	const take = (known: Known | undefined) => {
		if (known?.sort === "none") isNone = true;
		else if (known?.sort === "empty") why = graver(why, "empty");
		else if (known?.sort !== "safe") why = "option";
	};
	for (let at = 0; at < words.length; at++) {
		const word = words[at]!;
		if (word === "--") {
			const after = words.slice(at + 1);
			return { isNone, why, rest: upTo ? after : rest, after };
		}
		if (!word.startsWith("-") || word === "-") {
			if (upTo) return { isNone, why, rest: words.slice(at), after: [] };
			// What a variable or a command puts there can be an option, or nothing.
			if (word.startsWith("$")) why = "option";
			rest.push(word);
			continue;
		}
		/** A value never begins as an option does: what looks like one is looked at as one. */
		const skip = (known: Known | undefined, hasValue: boolean) => {
			if (known?.valued === true && !hasValue && words[at + 1]?.startsWith("-") === false) at++;
		};
		const [name = ""] = word.split("=", 1);
		const hasValue = word.length > name.length;
		const key = keyOf(name, options.single);
		// `--watch=false`: it runs once.
		if (/^--watch(?:all)?$/.test(key) && /=(?:false|0)$/.test(word)) continue;
		const known =
			options.names.get(key) ??
			// `--coverage.enabled`
			options.names.get(key.split(".", 1)[0]!) ??
			options.starts.find(([start]) => key.startsWith(start))?.[1];
		if (known !== undefined || word.startsWith("--")) {
			take(known);
			skip(known, hasValue);
			continue;
		}
		const letters = word.slice(1);
		if (options.single) {
			// `-j4`, `-DskipTests`: a capital or a number after its letter.
			const first = /^(?:[A-Z]|[a-z](?=\d))/.test(letters) ? options.names.get(`-${letters[0]}`) : undefined;
			take(first?.valued === true ? first : undefined);
			continue;
		}
		for (let letter = 0; letter < letters.length; letter++) {
			const one = options.names.get(`-${letters[letter]}`);
			take(one);
			if (one === undefined) break;
			if (one.valued) {
				skip(one, letter < letters.length - 1);
				break;
			}
		}
	}
	return { isNone, why, rest, after: [] };
}

const HELP = "--help -h --version";

/** Anything goes: for what is counted as uncertain whatever its options. */
const XARGS = made({
	safe: "-0 -r -t -x -n= -I= -i -L= -P= -d= -s= -a= -E= -J= -R= --null --no-run-if-empty --max-args= --max-procs= --replace= --max-lines= --delimiter=",
});

/** What runs the rest of its words as a command. */
export const WRAPPERS: Readonly<Record<string, Options>> = {
	env: made({ safe: "-i --ignore-environment -u= --unset= -C= --chdir=", none: HELP }),
	timeout: made({ safe: "-s= --signal= -k= --kill-after= --foreground -v --verbose", none: HELP }),
	nice: made({ safe: "-n= --adjustment=", none: HELP }),
	nohup: made({ none: HELP }),
	time: made({ safe: "-p -l -v -o= -f= -a", none: HELP }),
	exec: made({ safe: "-a= -c -l" }),
	command: made({ safe: "-p", none: "-v -V" }),
	builtin: made({}),
	caffeinate: made({ safe: "-d -i -m -s -u -t= -w=", none: HELP }),
	sudo: made({
		safe: "-u= --user= -g= --group= -E --preserve-env -H --set-home -n --non-interactive -S --stdin -A -k -C= -D= --chdir= -p= --prompt=",
		none: "-l --list -v --validate -V -K --remove-timestamp -e --edit --help --version",
	}),
	stdbuf: made({ safe: "-i= -o= -e= --input= --output= --error=", none: HELP }),
	npx: made({
		safe: "-y --yes --no --no-install -p= --package= -q --quiet --prefer-offline --offline --ignore-existing",
		none: `${HELP} -v`,
	}),
	xargs: XARGS,
};
export const RUNNERS = made({
	safe:
		"-p= --package= --with= --with-editable= --with-requirements= --env-file= -y --yes -q --quiet --frozen --locked --no-sync " +
		"--extra= --all-extras --group= --dev --no-dev --only-group= --all-groups --python= --project= --directory= --isolated " +
		"--offline --no-project --account= --no-masking",
	none: HELP,
});
export const SSH = made({ safe: "-i= -p= -o= -l= -F= -J= -t -T -q -A -a -x -C -4 -6 -n -v", none: "-V -G" });
export const SHELL = made({
	safe: "-c -e -u -x -v -l -i -a -b -f -h -m -p -r -B -E -H -P -T -o= -O= --norc --noprofile --login --posix --noediting --rcfile=",
	none: "-n --help --version -D",
});

export const MANAGER = made({
	safe:
		"-s --silent -q --quiet --prefix= -C= --dir= --cwd= -w= --workspace= -ws --workspaces --include-workspace-root " +
		"--loglevel= --color --no-color --verbose --offline --prefer-offline --no-fund --no-audit --no-update-notifier " +
		"--foreground-scripts --stream --aggregate-output --workspace-concurrency= --bun --bail --no-progress --reporter=",
	empty: "--if-present --filter= -F= -r --recursive --changed-files-ignore-pattern= --test-pattern=",
	none: `${HELP} -v -l`,
});
/** What a project's script gets. Names that mean the same nearly everywhere. */
export const SCRIPT = made({
	safe:
		"--all --ci --run --no-watch --coverage --no-coverage --runInBand --maxWorkers= --workers= --reporter= " +
		"--reporters= --config= --project= --browser= --headed --headless --bail --fail-fast --failfast --exitfirst --maxfail= " +
		"--verbose --silent --quiet --color --colors --no-color --fix --max-warnings= --strict --timeout= --testTimeout= --retries= " +
		"--race --forceExit --detectOpenHandles --cache --no-cache --cov= --cov-report= --tb= --parallel --no-parallel --jobs= " +
		"--noEmit --pretty --error-on-warnings --deny-warnings --test-timeout= --test-concurrency= --test-force-exit --serial " +
		"--outputFile= --logHeapUsage --pool= --no-file-parallelism --ext= --force",
	empty:
		"-t= -g= --grep= --testNamePattern= --test-name-pattern= --passWithNoTests --pass-with-no-tests --filter= --changed --onlyChanged " +
		"--changedSince= --findRelatedTests --staged --since= --affected --shard= --no-error-on-unmatched-pattern",
	none: "--help -h --version",
});
/** After a script's name both can stand. */
export const MANAGED = both(MANAGER, SCRIPT);

const JAVA_SWAYS = /skip|exclude|ignore|filter|failIfNo|\.fail/i;
/** Whether a property (`-DskipTests`, `ARGS=--list`) or a variable can change what a check does. */
export const sways = (word: string) =>
	/^SHELL\+?=/.test(word) ||
	(/^-[DP]/.test(word) && JAVA_SWAYS.test(word)) ||
	/^[A-Za-z_]\w*\+?=(?:.*[=\s'"])?-/.test(word);
/** Whether a linter is told to look for nothing: `--ignore ALL`, `--select ''`. */
export const isOff = (words: readonly string[]) =>
	/ (?:--ignore|--disable|-d|--allow|-A)[ =]all(?= )| --(?:select|enable)(?:=| (?= ))(?= )/i.test(
		` ${words.join(" ")} `,
	);
/** Variables that give a known check options. */
export const SWAYING =
	/^(?:MAKEFLAGS|GNUMAKEFLAGS|GOFLAGS|PYTEST_ADDOPTS|PYLINTRC|PYTHONOPTIMIZE|RUBYOPT|SPEC_OPTS|TESTOPTS|MAVEN_ARGS|MAVEN_OPTS|GRADLE_OPTS|TURBO_FILTER|ESLINT_FLAGS|SKIP|BASH_ENV|npm_config_(?:if_present|dry_run|script_shell|workspace|recursive|filter))\+?=|^NODE_OPTIONS\+?=.*--(?:test|check|require|import|eval)/i;

/** Of what runs a target by its name. */
const JVM = "-q --quiet -s --stacktrace --offline -p= --project-dir= --max-workers= -D= -P=";
export const TARGETS: Readonly<Record<string, Options>> = {
	make: made({
		safe:
			"-j= --jobs= -C= --directory= -f= --file= --makefile= -k --keep-going -s --silent --quiet -B --always-make -w --print-directory " +
			"--no-print-directory -l= -O= --output-sync= -r -R --warn-undefined-variables",
		none: `${HELP} -v -n --just-print --dry-run --recon -q --question -t --touch`,
		doubt: "-o= -W= -I= --old-file= --assume-old= --what-if= --assume-new= --new-file= --eval=",
	}),
	just: made({
		safe: "-f= --justfile= -d= --working-directory= -q --quiet -v --verbose --set= --shell= --color= --yes --dotenv-path= --dotenv-filename=",
		none:
			`${HELP} -V -s= --show= -l --list --summary --evaluate --dump -e --edit --choose --init --fmt --completions= --variables -c= ` +
			"--command= -n --dry-run --man --groups --usage=",
	}),
	task: made({
		safe:
			"-s --silent -v --verbose -d= --dir= -t= --taskfile= -f --force -o= --output= -p --parallel -c --color -C= --concurrency= -y " +
			"--yes -x --exit-code",
		none: `${HELP} -l --list -a --list-all --status --summary -n --dry --dry-run -i --init`,
	}),
	rake: made({
		safe: "-t --trace -q --quiet -s --silent -v --verbose -f= --rakefile= -m --multitask -j= --jobs= -I= -r= -N -G",
		none: `${HELP} -H -V -T= --tasks= -D= --describe= -P --prereqs -W= --where= -n --dry-run -A --all -e= --execute= -E= -p=`,
	}),
	gradle: made({
		single: true,
		safe:
			`${JVM} -i --info -d --debug -S --full-stacktrace -w --warn --warning-mode= --console= --daemon --no-daemon --parallel ` +
			"--no-parallel --rerun-tasks --rerun --build-cache --no-build-cache --configuration-cache --no-configuration-cache -b= -c= " +
			"--continue --no-continue --scan --no-scan -I= --init-script= --tests= --profile --refresh-dependencies --include-build=",
		none: `${HELP} -? -v -V -m --dry-run --status --stop --task=`,
		doubt: "-x= --exclude-task=",
	}),
	mvn: made({
		single: true,
		safe:
			"-B --batch-mode --no-transfer-progress -ntp -q --quiet -e --errors -X --debug -U -o --offline -T= --threads= -f= --file= " +
			"-pl= --projects= -am --also-make -amd -P= -D= --define= -V --show-version -s= -ff --fail-fast -fae --fail-at-end -N -rf= -C -c",
		none: `${HELP} -v`,
	}),
	turbo: made({
		safe:
			"--force --cache= --cache-dir= --concurrency= --continue= --output-logs= --log-order= --log-prefix= --no-cache --no-daemon " +
			"--ui= --env-mode= --parallel --cwd= --summarize --color --no-color --token= --team= --verbosity= -v -vv --framework-inference=",
		empty: "--filter= -F= --affected --only",
		none: `${HELP} --dry= --dry-run= --graph=`,
	}),
	nx: made({
		safe:
			"-t= --target= --targets= -c= --configuration= --skip-nx-cache --parallel= --verbose --output-style= --nx-bail --all --ci " +
			"--coverage --code-coverage --runInBand --no-cloud --tui= --max-parallel= --skip-remote-cache --base= --head=",
		empty: "--exclude= --projects= -p= --files= --uncommitted --untracked --passWithNoTests",
		none: `${HELP} --graph= --dry-run`,
	}),
	xcodebuild: made({
		single: true,
		safe:
			"-scheme= -project= -workspace= -destination= -configuration= -sdk= -quiet -verbose -derivedDataPath= -resultBundlePath= " +
			"-parallel-testing-enabled= -enableCodeCoverage= -testPlan= -xcconfig= -arch= -target= -jobs= -maximum-parallel-testing-workers= " +
			"-clonedSourcePackagesDirPath= -skipPackagePluginValidation -skipMacroValidation -allowProvisioningUpdates",
		empty: "-only-testing* -skip-testing* -only-test-configuration= -skip-test-configuration=",
		none: `${HELP} -list -version -showsdks -showBuildSettings -showdestinations -showTestPlans -n -dry-run -enumerate-tests`,
	}),
};
/** First words after which a target's name is only something to tell of. */
export const TELLS =
	/^(?:help|tasks|projects|properties|dependencies|dependencyInsight|ls|query|prune|gen|generate|info|show|graph|list|report|reset|watch|describe|config|migrate|login|link|daemon|build-for-testing)$/;

const TYPESCRIPT = made({
	single: true,
	safe:
		"-p= --project= --noEmit= --pretty= --strict= --skipLibCheck= --incremental= --tsBuildInfoFile= -b --build --force -f --verbose " +
		"--emitDeclarationOnly= --declaration= --declarationMap= --sourceMap= --outDir= --rootDir= --baseUrl= --target= -t= --module= -m= " +
		"--lib= --jsx= --types= --typeRoots= --esModuleInterop= --allowJs= --checkJs= --resolveJsonModule= --isolatedModules= " +
		"--moduleResolution= --noUnusedLocals= --noUnusedParameters= --noImplicitAny= --strictNullChecks= --noErrorTruncation= " +
		"--extendedDiagnostics --diagnostics --traceResolution --listFiles --listEmittedFiles --explainFiles --noEmitOnError= " +
		"--composite= --allowImportingTsExtensions= --stopBuildOnErrors --customConditions= --generateTrace= --checkers= --singleThreaded",
	none: `${HELP} -v --init --showConfig --listFilesOnly --clean --dry --all`,
});
const JEST = made({
	safe:
		"--ci --runInBand -i --maxWorkers= -w= --coverage --no-coverage --collectCoverage --collectCoverageFrom= --coverageDirectory= " +
		"--coverageReporters= --coverageProvider= --coverageThreshold= --verbose --silent --config= -c= --rootDir= --roots= --projects= " +
		"--selectProjects= --bail -b --forceExit --detectOpenHandles --cache --no-cache --cacheDirectory= --color --colors --no-color " +
		"--reporters= --testTimeout= --testEnvironment= --env= --testPathPattern= --testPathPatterns= --testPathIgnorePatterns= " +
		"--runTestsByPath --logHeapUsage --watchman --no-watchman --json --outputFile= --expand -e --noStackTrace --injectGlobals " +
		"--randomize --seed= --showSeed --workerIdleMemoryLimit= --openHandlesTimeout= --errorOnDeprecated --resetMocks --clearMocks " +
		"--restoreMocks --resetModules --testMatch= --testRegex= --maxConcurrency= --preset= --all --useStderr",
	empty:
		"-o --onlyChanged --changedSince= --changedFilesWithAncestor --lastCommit --findRelatedTests -t= --testNamePattern= " +
		"--passWithNoTests -f --onlyFailures --shard= --filter= --ignoreProjects=",
	none: `${HELP} -v --clearCache --showConfig --listTests --init`,
});
const VITEST = made({
	safe:
		"--run -c= --config= -r= --root= --dir= --reporter= --outputFile= --coverage --no-coverage --environment= --globals --pool= " +
		"--poolOptions= --threads --no-threads --single-thread --maxWorkers= --minWorkers= --fileParallelism --no-file-parallelism " +
		"--isolate --no-isolate --bail= --retry= --testTimeout= --hookTimeout= --teardownTimeout= --silent --hideSkippedTests --color " +
		"--no-color --no-watch --project= --typecheck --browser --mode= --sequence= --logHeapUsage --allowOnly --no-allowOnly " +
		"--clearScreen= --no-clearScreen --exclude= --disable-console-intercept --expandSnapshotDiff --maxConcurrency= --slowTestThreshold= " +
		"--cache= --no-cache --dom",
	empty: "--changed= --passWithNoTests -t= --testNamePattern= --shard=",
	none: `${HELP} -v --clearCache`,
});
const PYTEST = made({
	safe:
		"-k= -m= -v --verbose -q --quiet -s -x --exitfirst --maxfail= -l --showlocals --tb= -r= -n= --numprocesses= --maxprocesses= --dist= " +
		"--cov= --cov-report= --cov-config= --cov-branch --cov-fail-under= --cov-append --no-cov --junitxml= --junit-xml= --durations= " +
		"--durations-min= --timeout= --timeout-method= --lf --last-failed --ff --failed-first --nf --new-first --sw --stepwise --color= " +
		"--capture= -W= --pythonwarnings= --strict-markers --strict-config --strict --import-mode= --log-cli-level= --log-level= " +
		"--log-file= --log-file-level= --basetemp= --reruns= --reruns-delay= --random-order -p= -c= --config-file= --rootdir= --confcutdir= " +
		"--ignore= --ignore-glob= --deselect= --pyargs --no-header --no-summary --disable-warnings --disable-pytest-warnings " +
		"--asyncio-mode= --cache-clear --doctest-modules --doctest-glob= --full-trace --show-capture=",
	none: `${HELP} -V --co --collect-only --fixtures --funcargs --fixtures-per-test --markers --setup-plan --setup-only --cache-show=`,
});
const PHPUNIT = made({
	safe:
		"-c= --configuration= --colors= --coverage --coverage-text= --coverage-html= --coverage-clover= --coverage-xml= --min= " +
		"--no-coverage --stop-on-failure --stop-on-error --testdox -v --verbose --debug --bootstrap= --fail-on-warning --fail-on-risky " +
		"--order-by= --process-isolation --log-junit= --do-not-cache-result --parallel --processes= --bail --compact --ci",
	empty: "--filter= --testsuite= --group= --exclude-group= --exclude-testsuite= --dirty --retry",
	none:
		`${HELP} --list-tests --list-suites --list-groups --list-tests-xml= --list-test-files --check-version --atleast-version= ` +
		"--generate-configuration --migrate-configuration --warm-coverage-cache --init",
});

/** Of programs that check, whatever they are given. */
export const TOOLS: Readonly<Record<string, Options>> = {
	vitest: VITEST,
	jest: JEST,
	mocha: made({
		safe:
			"-r= --require= --recursive -t= --timeout= -R= --reporter= -O= --reporter-options= --exit -b --bail --config= --no-config -c " +
			"--color --colors --no-color --no-colors -p --parallel -j= --jobs= --retries= -u= --ui= --check-leaks --full-trace -s= --slow= " +
			"--file= --extension= --spec= --ignore= --exclude= --forbid-only --forbid-pending --sort --diff --no-diff --fail-zero --import= " +
			"--package= --no-package --no-opts --inline-diffs",
		empty: "-g= --grep= -f= --fgrep= -i --invert",
		none: `${HELP} -V --list-reporters --list-interfaces --dry-run`,
	}),
	ava: made({
		safe: "-s --serial -v --verbose -t --tap -c= --concurrency= -T= --timeout= --fail-fast --node-arguments= --config= --no-worker-threads -m= --match= --color --no-color",
		none: HELP,
	}),
	tap: made({
		safe: "-R= --reporter= -j= --jobs= -t= --timeout= --bail -b --no-bail --color --no-color -c -C --disable-coverage --no-coverage",
		none: `${HELP} -v`,
	}),
	uvu: made({
		safe: "-r= --require= -b --bail -i= --ignore= -c --color -C= --cwd= -t --tsmLoader",
		none: `${HELP} -v`,
	}),
	pytest: PYTEST,
	"py.test": PYTEST,
	tox: made({
		safe: "-e= -r --recreate -p= --parallel= -q --quiet -v --verbose -c= --conf= --skip-pkg-install -o --parallel-live --workdir= --root= --colored=",
		none: `${HELP} -l --listenvs -a --listenvs-all --showconfig -n --notest`,
	}),
	nox: made({
		safe:
			"-s= -e= --session= --sessions= -k= --keywords= -t= --tags= -r --reuse-existing-virtualenvs -R --reuse-venv= -f= --noxfile= -v " +
			"--verbose -p= --python= --pythons= -x --stop-on-first-error -db= --default-venv-backend= --error-on-missing-interpreters",
		none: `${HELP} -l --list --list-sessions --install-only`,
	}),
	rspec: made({
		safe:
			"-I= -r= --require= -f= --format= -o= --out= -c --color --colour --force-color --force-colour --no-color --no-colour --fail-fast= " +
			"--no-fail-fast -p= --profile= --no-profile -b --backtrace --order= --seed= -w --warnings",
		empty: "-P= --pattern= --exclude-pattern= -t= --tag= -e= --example= -E= --example-matches= --only-failures -n --next-failure",
		none: `${HELP} -v --dry-run --init`,
	}),
	phpunit: PHPUNIT,
	pest: PHPUNIT,
	bats: made({
		safe:
			"-r --recursive -t --tap -p --pretty -j= --jobs= -T --timing -F= --formatter= --report-formatter= -o= --output= --verbose-run " +
			"--print-output-on-failure -x --trace --no-tempdir-cleanup --show-output-of-passing-tests",
		empty: "-f= --filter= --filter-tags= --filter-status=",
		none: `${HELP} -v -c --count`,
	}),
	ctest: made({
		single: true,
		safe:
			"-V --verbose -VV --extra-verbose -Q --quiet --output-on-failure -j= --parallel= -C= --build-config= --test-dir= --timeout= " +
			"--stop-on-failure --progress --schedule-random -O= --output-log= --output-junit= --repeat= --preset= --no-tests=",
		empty: "-R= --tests-regex= -E= --exclude-regex= -L= --label-regex= -LE= --label-exclude= -I= --tests-information= --rerun-failed",
		none: `${HELP} -H -N --show-only= --print-labels --list-presets`,
	}),
	tsc: TYPESCRIPT,
	tsgo: TYPESCRIPT,
	"vue-tsc": TYPESCRIPT,
	"svelte-check": made({
		safe: "--tsconfig= --no-tsconfig --workspace= --threshold= --output= --fail-on-warnings --ignore= --compiler-warnings= --incremental --tsgo --color --no-color",
		none: `${HELP} -v`,
	}),
	mypy: made({
		safe:
			"--strict --config-file= --python-version= --platform= -p= --package= -m= --module= --ignore-missing-imports --show-error-codes " +
			"--pretty --no-pretty --incremental --no-incremental --cache-dir= --exclude= --explicit-package-bases --namespace-packages " +
			"--warn-unused-ignores --warn-unreachable --warn-return-any --warn-redundant-casts --warn-unused-configs --disallow-untyped-defs " +
			"--disallow-incomplete-defs --disallow-untyped-calls --disallow-any-generics --check-untyped-defs --no-implicit-optional " +
			"--strict-equality --no-error-summary --error-summary --show-column-numbers --show-error-context --no-color-output --color-output " +
			"--python-executable= --enable-error-code= --junit-xml= --sqlite-cache -v --verbose",
		none: `${HELP} -V --install-types`,
	}),
	pyright: made({
		safe: "-p= --project= --pythonversion= --pythonplatform= --pythonpath= -v= --venvpath= --level= --outputjson --warnings --stats --verbose --threads=",
		none: `${HELP} --createstub=`,
	}),
	eslint: made({
		safe:
			"--ext= -c= --config= --max-warnings= --fix --fix-type= --quiet --cache --cache-location= --cache-file= --cache-strategy= -f= " +
			"--format= -o= --output-file= --color --no-color --rulesdir= --resolve-plugins-relative-to= --ignore-path= --ignore-pattern= " +
			"--no-ignore --report-unused-disable-directives --report-unused-disable-directives-severity= " +
			"--parser= --parser-options= --env= --global= --plugin= --no-inline-config --stats --debug --concurrency= --flag= " +
			"--no-warn-ignored --exit-on-fatal-error",
		empty: "--no-error-on-unmatched-pattern --pass-on-no-patterns",
		doubt: "--rule=",
		none: `${HELP} -v --init --env-info --print-config= --inspect-config --mcp`,
	}),
	oxlint: made({
		safe:
			"-c= --config= --tsconfig= --fix --fix-suggestions --deny-warnings --max-warnings= --quiet --type-aware --type-check -D= --deny= " +
			"-W= --warn= -A= --allow= -f= --format= --threads= --ignore-path= --ignore-pattern= --no-ignore --import-plugin --react-plugin --jsx-a11y-plugin --nextjs-plugin --jest-plugin --vitest-plugin --promise-plugin --node-plugin",
		empty: "--no-error-on-unmatched-pattern",
		none: `${HELP} -V --rules --print-config --init --lsp`,
	}),
	stylelint: made({
		safe:
			"--config= --config-basedir= --fix= --max-warnings= --mw= -f= --formatter= --custom-formatter= --cache --cache-location= " +
			"--cache-strategy= -q --quiet -i= --ignore-path= --ip= --ignore-pattern= --color --no-color --custom-syntax= -o= --output-file= " +
			"--report-needless-disables --rd",
		empty: "--allow-empty-input --aei",
		none: `${HELP} -v --print-config --env-info`,
	}),
	shellcheck: made({
		safe:
			"-x --external-sources -s= --shell= -S= --severity= -e= --exclude= -i= --include= -f= --format= -C= --color= -o= --enable= -P= " +
			"--source-path= -a --check-sourced -W= --wiki-link-count= --norc --rcfile= --extended-analysis=",
		none: `${HELP} -V --list-optional`,
	}),
	swiftlint: made({
		safe: "--strict --config= --quiet --path= --reporter= --no-cache --cache-path= --force-exclude --progress --output=",
		none: HELP,
	}),
	rubocop: made({
		safe:
			"-a -A --autocorrect --autocorrect-all --auto-correct --auto-correct-all -P --parallel --no-parallel -c= --config= -f= --format= " +
			"-o= --out= --only= --except= -D --display-cop-names -d --debug --force-exclusion --cache= -F --fail-fast --color --no-color " +
			"--server --no-server -S --display-style-guide -E --extra-details -l --lint -r= --require= --plugin=",
		none:
			`${HELP} -v -V -L --list-target-files --show-cops= --show-docs-url= --init --start-server --stop-server --restart-server ` +
			"--server-status",
	}),
	flake8: made({
		safe:
			"--config= --append-config= --isolated --select= --extend-select= --ignore= --extend-ignore= --exclude= --extend-exclude= " +
			"--filename= --per-file-ignores= --max-line-length= --max-doc-length= --max-complexity= --statistics --count --show-source " +
			"--no-show-source --format= -j= --jobs= -v --verbose -q --quiet --color= --output-file= --tee --doctests",
		none: `${HELP} --bug-report`,
	}),
	pylint: made({
		safe:
			"--rcfile= -j= --jobs= -d= --disable= -e= --enable= -f= --output-format= -r= --reports= -s= --score= --fail-on= --ignore= " +
			"--ignore-patterns= --ignore-paths= --load-plugins= -E --errors-only --recursive= --max-line-length= --py-version= -v --verbose " +
			"--persistent= --output= --msg-template=",
		none:
			`${HELP} --long-help --list-msgs --list-msgs-enabled --list-groups --list-conf-levels --list-extensions --help-msg= ` +
			"--generate-rcfile --generate-toml-config",
	}),
	actionlint: made({
		single: true,
		safe: "-color -no-color -verbose -debug -oneline -ignore= -shellcheck= -pyflakes= -format= -config-file= -stdin-filename=",
		none: `${HELP} -init-config`,
	}),
	hadolint: made({
		safe: "-c= --config= --ignore= -f= --format= --no-color --trusted-registry= --strict-labels --require-label= --error= --warning= -V --verbose",
		none: `${HELP} -v`,
	}),
	prettier: made({
		safe:
			"-c --check --config= --no-config --no-editorconfig --config-precedence= --ignore-path= --log-level= --cache --cache-location= " +
			"--cache-strategy= --plugin= --parser= --color --no-color",
		empty: "-u --ignore-unknown --no-error-on-unmatched-pattern",
		none: `${HELP} -v --support-info --find-config-path= --file-info=`,
	}),
};

const CARGO =
	"--workspace --all -p= --package= --exclude= --lib --bins --bin= --tests --test= --examples --example= --benches --bench= --all-targets " +
	"--features= -F= --all-features --no-default-features -r --release --profile= --locked --frozen --offline -j= --jobs= -q --quiet -v " +
	"--verbose --target= --target-dir= --manifest-path= --color= --no-fail-fast --keep-going --message-format= --config= -Z=";
const GO = "-v -x -a -race -tags= -mod= -modfile= -ldflags= -gcflags= -buildvcs= -trimpath -p= -C= -overlay= -pgo=";
const DENO =
	"-A --allow-* --unstable* -c= --config= --no-config -q --quiet --lock= --no-lock --frozen --import-map= --node-modules-dir= --reload= -r";
const DART = "--no-pub --pub --suppress-analytics --verbose -v --color --no-color";

/** Of programs that check with one of these as their first word. */
export const VERBS: Readonly<Record<string, Readonly<Record<string, Options>>>> = {
	playwright: {
		test: made({
			safe:
				"--project= --reporter= --workers= -j= -c= --config= --headed --browser= --retries= --repeat-each= --timeout= --global-timeout= " +
				"--max-failures= -x --fully-parallel --forbid-only --trace= --output= --quiet -g= --grep= --grep-invert= --gv= --tsconfig= " +
				"--fail-on-flaky-tests --no-deps --name=",
			empty: "--pass-with-no-tests --shard= --only-changed= --last-failed --test-list= --test-list-invert=",
			none: `${HELP} -V --list`,
		}),
	},
	cypress: {
		run: made({
			safe:
				"-b= --browser= --headless --headed -s= --spec= -c= --config= -C= --config-file= -e= --env= -r= --reporter= -o= --reporter-options= " +
				"--component --e2e --record= -k= --key= --parallel --ci-build-id= --group= -t= --tag= -P= --project= -p= --port= -q --quiet " +
				"--posix-exit-codes",
			empty: "--pass-with-no-tests",
			none: `${HELP} -v`,
		}),
	},
	karma: {
		start: made({
			safe: "--single-run --no-single-run --browsers= --reporters= --log-level= --auto-watch --no-auto-watch --port= --colors --no-colors",
			none: HELP,
		}),
	},
	biome: Object.fromEntries(
		["check", "lint", "ci"].map((verb) => [
			verb,
			made({
				safe:
					"--write --fix --apply --apply-unsafe --unsafe --error-on-warnings --config-path= --max-diagnostics= --colors= --verbose " +
					"--reporter= --log-level= --log-kind= --use-server --files-max-size= --threads=",
				empty: "--staged --changed --since= --no-errors-on-unmatched --files-ignore-unknown=",
				none: `${HELP} -V`,
			}),
		]),
	),
	ruff: {
		check: made({
			safe:
				"--fix --no-fix --unsafe-fixes --no-unsafe-fixes --select= --extend-select= --ignore= --extend-ignore= --per-file-ignores= " +
				"--extend-per-file-ignores= --fixable= --unfixable= --config= --isolated --output-format= -o= --output-file= --target-version= " +
				"--line-length= --preview --no-preview -n --no-cache --cache-dir= --exclude= --extend-exclude= --force-exclude " +
				"--respect-gitignore --statistics --show-fixes --exit-non-zero-on-fix --exit-non-zero-on-format -q --quiet -v --verbose -s " +
				"--silent --color=",
			none: `${HELP} -V --show-settings --show-files`,
		}),
	},
	cargo: {
		test: made({ safe: `${CARGO} --doc`, none: `${HELP} -V --no-run --list` }),
		nextest: made({
			safe: `${CARGO} -E= --filterset= --filter-expr= --retries= --test-threads= --no-capture --run-ignored= --fail-fast -P= --cargo-profile= --failure-output= --success-output= --status-level= --final-status-level= --hide-progress-bar`,
			none: `${HELP} -V --no-run`,
		}),
		check: made({ safe: CARGO, none: `${HELP} -V` }),
		clippy: made({
			safe: `${CARGO} --fix --allow-dirty --allow-staged --allow-no-vcs --no-deps`,
			none: `${HELP} -V --explain=`,
		}),
	},
	go: {
		test: made({
			single: true,
			safe:
				`${GO} -json -count= -timeout= -cover -coverprofile= -covermode= -coverpkg= -parallel= -short -failfast -fullpath -shuffle= -cpu= ` +
				"-bench= -benchmem -benchtime= -outputdir= -vet= -work",
			empty: "-run= -skip=",
			none: `${HELP} -c -n -list=`,
		}),
		vet: made({ single: true, safe: GO, none: `${HELP} -n` }),
	},
	"golangci-lint": {
		run: made({
			safe:
				"-c= --config= --no-config --timeout= --fix -v --verbose --out-format= --output -j= --concurrency= --build-tags= --tests= --fast " +
				"--fast-only --default= --allow-parallel-runners --allow-serial-runners --max-same-issues= --max-issues-per-linter= -E= --enable= " +
				"-D= --disable= --enable-only= --enable-all --disable-all --color= --modules-download-mode= --show-stats --path-prefix= " +
				"--path-mode= --sort-results --go=",
			none: HELP,
		}),
	},
	deno: {
		test: made({
			safe: `${DENO} --parallel --coverage= --clean --fail-fast= --reporter= --junit-path= --doc --shuffle= --trace-leaks --env-file= --check=`,
			empty: "--filter= --permit-no-files --ignore= --changed --related=",
			none: `${HELP} --no-run`,
		}),
		check: made({ safe: `${DENO} --all --doc --doc-only --check-js`, none: HELP }),
		lint: made({
			safe: `${DENO} --fix --rules-include= --rules-exclude= --rules-tags= --compact --json --ignore= --ext=`,
			empty: "--permit-no-files",
			none: `${HELP} --rules`,
		}),
	},
	swift: {
		test: made({
			safe:
				"--parallel --no-parallel --num-workers= --enable-code-coverage --disable-code-coverage -c= --configuration= --package-path= " +
				"--build-path= --scratch-path= -v --verbose -q --quiet --xunit-output= --enable-xctest --enable-swift-testing -j= --jobs=",
			empty: "--filter= --skip= -s= --specifier=",
			none: `${HELP} -l --list-tests --show-codecov-path --show-code-coverage-path`,
		}),
	},
	dotnet: {
		test: made({
			safe:
				"-c= --configuration= --no-build --no-restore --nologo -v= --verbosity= -l= --logger= --collect= -f= --framework= -r= " +
				"--results-directory= --runtime= -s= --settings= --blame --blame-* -a= --arch= --os= --tl= -e= --environment= -o= --output= --artifacts-path=",
			empty: "--filter= --minimum-expected-tests=",
			none: `${HELP} -? -t --list-tests`,
		}),
	},
	mix: {
		test: made({
			safe:
				"--trace --cover --color --no-color --max-failures= --seed= --warnings-as-errors --slowest= --formatter= --max-cases= --timeout= " +
				"--raise --force --no-deps-check",
			empty: "--only= --exclude= --include= --stale --failed --partitions= --name-pattern=",
			none: HELP,
		}),
	},
	rails: Object.fromEntries(
		["test", "spec"].map((verb) => [
			verb,
			made({
				safe:
					"-v --verbose -b --backtrace -d --defer-output -f --fail-fast -c --color --no-color -s= --seed= -e= --environment= -p --pride -w " +
					"--warnings -j= --profile=",
				empty: "-n= --name= -i= --include= -x= --exclude=",
				none: HELP,
			}),
		]),
	),
	...Object.fromEntries(
		["flutter", "dart"].map((name) => [
			name,
			{
				test: made({
					safe:
						`${DART} --coverage= -r= --reporter= -j= --concurrency= --machine --timeout= -d= --device-id= --dart-define= --flavor= ` +
						"--test-randomize-ordering-seed= --fail-fast -p= --platform= --file-reporter= --chain-stack-traces",
					empty: "-n= --name= -N= --plain-name= -t= --tags= -x= --exclude-tags= --total-shards= --shard-index=",
					none: HELP,
				}),
				analyze: made({
					safe: `${DART} --fatal-infos --fatal-warnings --no-fatal-infos --no-congratulate --congratulate --format=`,
					none: HELP,
				}),
			},
		]),
	),
	"pre-commit": {
		run: made({
			safe: "-a --all-files -v --verbose --show-diff-on-failure --color= -c= --config= --hook-stage= --fail-fast",
			empty: "--files= --from-ref= --to-ref= -s= -o= --source= --origin=",
			none: HELP,
		}),
	},
};

/** After `--`, what the program under it gets. */
export const PASSED_ON: Readonly<Record<string, Options>> = {
	"cargo test": made({
		safe: "--nocapture --no-capture --show-output --test-threads= --color= --format= -q --quiet --include-ignored --report-time",
		empty: "--ignored --exact --skip=",
		none: `${HELP} --list`,
	}),
	"cargo nextest": made({
		safe: "--nocapture --no-capture --include-ignored",
		empty: "--ignored --exact --skip=",
		none: HELP,
	}),
	"cargo clippy": made({ safe: "-D= --deny= -W= --warn= -A= --allow= -F= --forbid= --no-deps", none: HELP }),
};

const NODE =
	"-r= --require= --import= --loader= --experimental-loader= -C= --conditions= --experimental-* --no-warnings --disable-warning= " +
	"--enable-source-maps --max-old-space-size= --max-semi-space-size= --stack-trace-limit= --stack-size= --env-file= --env-file-if-exists= " +
	"--trace-* --unhandled-rejections= --no-deprecation --throw-deprecation --expose-gc --tls-* --no-experimental-* --tsconfig= --heap*";
const PYTHON = made({ safe: "-W= -X= -B -u -E -s -S -I -P -q -b -v", none: `${HELP} -V -c= -i` });
export const PROGRAMS: Readonly<Record<string, Options>> = {
	node: made({
		safe: NODE,
		none: `${HELP} -v -c --check -e= --eval= -p= --print= -i --interactive --run= --v8-options`,
	}),
	tsx: made({ safe: NODE, none: `${HELP} -v -c --check -e= --eval= -p= --print= -i` }),
	"ts-node": made({
		safe: "-P= --project= -T --transpile-only --transpileOnly -r= --require= --esm --files --swc -O= --compilerOptions= --type-check",
		none: `${HELP} -v -vv --showConfig -e= --eval= -p --print -i`,
	}),
	python: PYTHON,
	python3: PYTHON,
	ruby: made({ safe: "-I= -r= -w -W= -E= --yjit --jit --enable= --disable=", none: `${HELP} -v -c -y -e=` }),
	sh: SHELL,
	bash: SHELL,
	zsh: SHELL,
};
/** Of Node's own test runner, before and after `--test`. */
export const NODE_TESTS = both(
	made({
		safe:
			"--test --test-reporter= --test-reporter-destination= --test-concurrency= --test-timeout= --test-force-exit --test-isolation= " +
			"--test-coverage-* --experimental-test-coverage --experimental-test-module-mocks --test-global-setup=",
		empty: "--test-name-pattern= --test-skip-pattern= --test-only --test-shard=",
	}),
	PROGRAMS.node!,
);
export const UNITTEST = made({
	safe: "-s= --start-directory= -p= --pattern= -t= --top-level-directory= -v --verbose -q --quiet -f --failfast -b --buffer -c --catch --locals --durations=",
	empty: "-k=",
	none: HELP,
});
