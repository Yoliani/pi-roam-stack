# Contributing

## Set up

You need Node 26.15.1 or newer. Each plugin has its own dependencies, Pi Roam among them; the root has none.

```sh
cd plugins/pi-roam-captains
npm install --ignore-scripts
```

## Make the change

- One branch per change, and one change per pull request.
- If people will notice it, bump the version in `plugin.json`, `package.json` and `package-lock.json`, add it to the plugin's `CHANGELOG.md` and update its README.
- If it changes what is stored, add a version with its migration and a test that opens the old data.
- If it fixes a bug, add a test that fails without the fix.

## Check it

In the plugin you changed:

| Command | What it does | Where |
| --- | --- | --- |
| `npm run format` | Formats and fixes with Biome | Every plugin |
| `npm run check` | Types, lint and whether Pi Roam can load it | Every plugin |
| `npm test` | Server and logic tests | Every plugin |
| `npm run test:page` | Page tests, in a page of a real browser | Every plugin that has them |
| `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` | Pictures of a throwaway Pi | Annotations, Captains, File previews, Pull requests, Usage and Visuals |

Page tests need Chrome or Chromium. If none is found, though Playwright has one, name its binary in `CHROMIUM_BIN`.

`npm test` and `npm run test:page` run under a memory guard, `test/memory-guard.ts`. It ends the run, with every process it started, once together they hold more than 6 GB; the largest normal run takes about 4.6 GB. `TEST_MEMORY_LIMIT_GB=8 npm test` sets another limit, and `TEST_MEMORY_PEAK=1` prints the peak. For a single test, go through npm too, so the guard stays: `NODE_OPTIONS='--test-name-pattern="part of its name"' npm run test:page`.

Never compare an element in an assertion: when `assert.equal(element, null)` fails, Node prints the element and through React the whole page, gigabytes a second. Write `assert.ok(element === null)`, or compare its text or a count. `npm run check` refuses the plain cases. It can't see an element that comes from a variable, a helper or a list.

Both files are the same in every plugin. Change them in `tools/test-guard/`, run `node tools/test-guard/sync.ts` to copy them, and `node --test tools/test-guard/test/*.test.ts` to test them.

CI checks that Pi Roam can load every plugin, that each has the memory guard, and that no test compares an element. It doesn't run the plugins' tests, so say in the pull request what you ran and what you left untested.

## Add a plugin

Put it in `plugins/`, with a `plugin.json`, `package.json`, `README.md` and `CHANGELOG.md`, and add its row to the table in the [README](README.md). Once git knows its files, `node tools/test-guard/sync.ts` gives it the memory guard.
