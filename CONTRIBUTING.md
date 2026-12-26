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
| `CHROMIUM_BIN=<chromium> npm run shots -- [folder]` | Pictures of a throwaway Pi | Annotations, Captains, Pull requests, Usage and Visuals |

Page tests need Chrome or Chromium. If none is found, though Playwright has one, name its binary in `CHROMIUM_BIN`.

CI only checks that Pi Roam can load every plugin, so say in the pull request what you ran and what you left untested.

## Add a plugin

Put it in `plugins/`, with a `plugin.json`, `package.json`, `README.md` and `CHANGELOG.md`, and add its row to the table in the [README](README.md).
