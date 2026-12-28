// Commands that end with exit code 0 though they checked nothing, or though it says nothing of what they found: none of
// them may count as passed.
import assert from "node:assert/strict";
import { it } from "node:test";
import { saysEmpty, shown } from "../proof.ts";
import { readLine } from "../shell-line.ts";

const AT = { folder: "/work/app", home: "/work/app" };
/** How each check of `line` ended, the line with 0. */
const ends = (line: string, exit = 0) =>
	readLine(line, { exit }, AT).flatMap((found) =>
		found.type === "change"
			? []
			: ["exit" in found.end ? (found.end.exit === 0 ? "passed" : "failed") : found.end.why],
	);
/** A test for each of `lines`, so that each fails for itself. */
const each = (what: string, lines: string, ...expected: string[]) => {
	for (const line of lines
		.trim()
		.split("\n")
		.map((one) => one.trim()))
		it(`${what}: ${line}`, () => assert.deepEqual(ends(line), expected));
};

each(
	"is no check",
	`command -v vitest
	command -V eslint
	command -v npm test
	make -n test
	make -kn test
	make --question test
	make -t test
	just --show test
	just --dry-run test
	task --list test
	rake -T test
	gradle -m test
	gradle help --task test
	gradle build -x test
	nx show project test
	turbo ls test
	pytest --co
	pytest --fixtures
	python3 -m pytest --collect-only -q
	ctest -N
	go test -list . ./...
	go test -c ./...
	go test -n ./...
	jest --clearCache
	cargo test --no-run
	cargo test -- --list
	cargo nextest list
	golangci-lint linters
	swift test list
	dotnet test --list-tests
	playwright test --list
	rspec --dry-run
	sudo -l npm test
	sudo -v npm test
	eslint --env-info
	eslint --print-config a.js
	ruff check --show-settings
	ruff check --show-files
	mypy --install-types
	pylint --list-msgs
	rubocop -L
	tsc --showConfig
	tsc --build --clean
	tsc -b --dry
	node --check test.js
	node -c scripts/check.mjs
	ruby -c test.rb
	bash -n test.sh
	bash -nc 'npm test'
	npm test -v
	npm run test:setup
	make test-clean`,
);

each(
	"says nothing with 0, by an option",
	`ruff check --exit-zero
	ruff check -e .
	ruff check --fix-only .
	ruff check --diff .
	pylint --exit-zero src
	flake8 --exit-zero
	golangci-lint run --issues-exit-code=0
	hadolint --no-fail Dockerfile
	swiftlint lint --lenient
	make -i test
	make test ARGS=--list
	MAKEFLAGS=-n make test
	export MAKEFLAGS=-n && make test
	PYTEST_ADDOPTS=--co pytest
	pnpm --no-bail -r test
	mvn verify -DskipTests
	mvn test -fn
	gradle check -x test
	go vet -json ./...
	tsc --noCheck
	jest -u
	vitest run -u
	python3 -O -m pytest
	mypy --install-types --non-interactive src
	vitest run --some-new-option
	eslint --some-new-option .
	npm test -- --some-new-option
	./scripts/verify.sh --some-new-option
	timeout --some-new-option 5 npm test
	ssh -f host npm test
	npm test -- $ARGS
	npx eslint $(git diff --name-only)
	pytest --cov --some-new-option
	make SHELL=/bin/true test
	set -n; npm test
	set -o noexec && npm test
	jest --watch
	jest --watchAll
	vitest --watch
	vitest watch
	npm test -- --watch
	eslint --rule 'no-undef: 0' .
	eslint --no-config-lookup .
	ruff check --ignore ALL .
	ruff check --select '' .
	pylint --disable=all src
	pylint -d all src
	oxlint -A all`,
	"option",
);

each(
	"says nothing with 0, as it may have found nothing",
	`jest --passWithNoTests
	vitest run --passWithNoTests
	npm test -- --passWithNoTests
	playwright test --pass-with-no-tests
	jest --onlyChanged
	vitest run --changed
	vitest related src/a.ts
	jest -t login
	vitest run -t login
	mocha --grep login
	node --test --test-name-pattern=login
	go test -run Login ./...
	go test -count=0 ./...
	cargo test login
	cargo test -- login
	ctest -R login
	rspec -e login
	dotnet test --filter login
	ls *.ts | xargs eslint
	git diff --name-only | xargs -r npx vitest run
	find . -name x | xargs -I{} sh -c 'npm test'
	eslint --no-error-on-unmatched-pattern .
	stylelint --allow-empty-input a.css
	biome check --staged
	biome check --no-errors-on-unmatched .
	pre-commit run
	npm run test --if-present
	pnpm --filter web test
	pnpm -r test
	nx affected -t test
	nx format:check
	turbo run test --filter=web
	node --test
	node --test 'test/*.test.ts'
	node --test tests
	python3 -m unittest
	python3 -m unittest discover -s tests
	eslint
	eslint --fix
	stylelint
	ctest
	ctest --test-dir build
	uvu tests login
	cargo nextest run login
	phpunit --testsuite unit`,
	"empty",
);

it("says passed of the ways checks are mostly run", () => {
	for (const line of `npm test
		npm --silent test
		npm test -w web
		npm run lint -- --max-warnings=0
		npm test -- --coverage --runInBand
		pnpm -C web test
		yarn test --ci
		vitest
		vitest --watch=false
		jest --watchAll=false
		ctest --test-dir build --no-tests=error
		vitest run --config a.ts --coverage.enabled --reporter=dot a.test.ts
		jest --ci --runInBand --maxWorkers=2 src
		pytest -v
		pytest -xvs -k slow tests
		pytest -n4 --cov=src --cov-report term --tb short
		go test -v -race -count=1 ./...
		go vet ./...
		cargo test --workspace --all-features
		cargo test -- --nocapture --test-threads=1
		cargo clippy --all-targets -- -D warnings
		cargo clippy -- -Dwarnings
		cargo nextest run
		tsc -p . --noEmit
		tsc --noemit --pretty false
		tsc -b
		vue-tsc --noEmit
		mypy --strict src
		eslint . --ext .ts,.tsx --max-warnings 0 --fix
		biome ci .
		biome check --error-on-warnings .
		ruff check . --select E,F
		prettier --check .
		golangci-lint run ./...
		shellcheck -x a.sh
		make -j4 -C web test
		just test
		gradle test --no-daemon
		./gradlew :app:test
		mvn -B test
		nx test web
		nx run-many -t test
		turbo run test
		playwright test --project=chromium
		node --import tsx --test --test-timeout=1000 test/a.test.ts
		python3 -m unittest tests.test_a
		uv run --frozen pytest -q
		bundle exec rspec
		pre-commit run --all-files
		sudo -u ci npm test
		env -i PATH=/bin npm test
		CI=1 NODE_OPTIONS=--max-old-space-size=8192 npm test
		timeout -k 5 600 npm test
		bash -euo pipefail -c 'npm test'
		bash -x scripts/test.sh
		./scripts/verify.sh --all`
		.split("\n")
		.map((one) => one.trim()))
		assert.deepEqual(ends(line), ["passed"], line);
});

it("takes a 0 its meaning where the output says that nothing was there to check", () => {
	for (const output of [
		"make: 'test' is up to date.",
		"make[1]: Nothing to be done for `test'.",
		"ℹ tests 0\nℹ pass 0",
		"No tests found, exiting with code 0",
		"No test files found, exiting with code 0",
		"running 0 tests\n\ntest result: ok. 0 passed",
		"?   \ta/b\t[no test files]",
		"ok  \ta/b\t0.1s [no tests to run]",
	])
		assert.ok(saysEmpty(output), output);
	for (const output of [
		"ℹ tests 10\nℹ pass 10",
		"running 0 tests\nrunning 3 tests",
		"?   \ta\t[no test files]\nok  \tb\t0.1s",
		"all good",
	])
		assert.ok(!saysEmpty(output), output);
});

it("still says failed, whatever the options: it didn't pass", () => {
	for (const line of [
		"jest --passWithNoTests",
		"ls | xargs eslint",
		"vitest run --some-new-option",
		"go test -run A ./...",
	])
		assert.deepEqual(ends(line, 1), ["failed"], line);
	assert.deepEqual(ends("ruff check --show-settings", 1), []);
});

for (const [line, safe] of [
	["npm test -u admin:hunter2", "npm test -u [hidden]"],
	["npm test -uadmin:hunter2", "npm test -u[hidden]"],
	["npm test --user=admin:hunter2", "npm test --user=[hidden]"],
	["npm test --proxy-user admin:hunter2", "npm test --proxy-user [hidden]"],
	["npm test --pw hunter2", "npm test --pw [hidden]"],
	["npm test --db-pass hunter2", "npm test --db-pass [hidden]"],
	["npm test --pwd=hunter2", "npm test --pwd=[hidden]"],
	["DBPW=hunter2 npm test", "DBPW=[hidden] npm test"],
	["npm test --dbPass hunter2", "npm test --dbPass [hidden]"],
	["npm test sk-ant-abcdefgh12345", "npm test [hidden]"],
	["npm test ghp_16charsonly12345", "npm test [hidden]"],
	["npm test gho_abc12345", "npm test [hidden]"],
	["npm test github_pat_abc12345", "npm test [hidden]"],
	["npm test xoxb-123-abc", "npm test [hidden]"],
	["npm test AKIAABCDEFGH1234", "npm test [hidden]"],
	["npm test glpat-abc12345", "npm test [hidden]"],
	["npm test npm_abc12345", "npm test [hidden]"],
	["npm test --x=ghp_abc12345", "npm test --x=[hidden]"],
	["npm test 'x-api-key: abc12345'", "npm test 'x-api-key: [hidden]'"],
	["npm test 'X-Auth-Token: two words'", "npm test 'X-Auth-Token: [hidden]'"],
	["npm test 'Authorization: token abc'", "npm test 'Authorization: [hidden]'"],
	["npm test 'Cookie: sid=abc'", "npm test 'Cookie: [hidden]'"],
	["npm test x-api-key:abc12345", "npm test x-api-key:[hidden]"],
	["npm run test AWS_SECRET_ACCESS_KEY=abc", "npm run test AWS_SECRET_ACCESS_KEY=[hidden]"],
	["npm test -e API_KEY=abc", "npm test -e API_KEY=[hidden]"],
	["npm test 'API_KEY=two words'", "npm test 'API_KEY=[hidden]'"],
	["npm test eyJhbGciOi.eyJzdWIi.abc", "npm test [hidden]"],
	[`npm test '{"apiKey":"abc"}'`, `npm test '{"apiKey":"[hidden]"}'`],
] as const)
	it(`hides the key in: ${line}`, () => assert.equal(shown(line), safe));

it("leaves what only resembles a key", () => {
	for (const line of [
		"npm run auth:test",
		"npm run test:auth -- src/tokens.test.ts",
		"jest --passWithNoTests src",
		"npm test --user admin",
		"npm run task-runner-test",
		"npm_config_loglevel=error npm test",
		"pytest tests/test_keys.py::test_a -k 'a and b'",
	])
		assert.equal(shown(line), line);
});
